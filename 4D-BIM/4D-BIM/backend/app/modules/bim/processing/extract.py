"""Read an IFC with IfcOpenShell: elements, storeys, properties, task codes and triangulated geometry."""
import math
import multiprocessing
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from app.core.logging import get_logger
from app.modules.bim.processing.glb import MeshNode, Primitive, write_glb
from app.utils.codes import split_codes

log = get_logger(__name__)

PSET_NAME = "4DBIM_Schedule"
PROP_NAME = "TaskCode"
_SKIP_CLASSES = ("IfcFeatureElement", "IfcVirtualElement", "IfcOpeningElement")
_MAX_PROPS = 400


class IfcInvalid(Exception):
    """The file cannot be read as IFC. Retrying will not help."""


@dataclass
class ExtractedElement:
    global_id: str
    ifc_class: str
    name: str
    type_name: str
    level: str
    tag: str
    parent_global_id: str | None
    ifc_task_codes: list[str]
    properties: dict
    has_geometry: bool = False


@dataclass
class ExtractResult:
    schema: str
    levels: list[dict]
    elements: list[ExtractedElement] = field(default_factory=list)
    mesh_count: int = 0


def _json_safe(v):
    if isinstance(v, (str, int, bool)) or v is None:
        return v
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, (list, tuple)):
        return [_json_safe(x) for x in v][:50]
    if isinstance(v, dict):
        return {str(k): _json_safe(x) for k, x in v.items() if k != "id"}
    return str(v)[:500]


def _storey(el, ue):
    obj = el
    for _ in range(12):
        parent = ue.get_container(obj) or ue.get_aggregate(obj)
        if parent is None:
            return None
        if parent.is_a("IfcBuildingStorey"):
            return parent
        obj = parent
    return None


def _material_rgba(m) -> tuple[float, float, float, float]:
    rgb = (0.78, 0.78, 0.78)
    try:
        d = m.diffuse
        if hasattr(d, "r"):
            rgb = tuple(float(getattr(d, ch)() if callable(getattr(d, ch)) else getattr(d, ch)) for ch in "rgb")
        elif hasattr(d, "components"):
            rgb = tuple(float(x) for x in d.components[:3])
        else:
            rgb = tuple(float(x) for x in list(d)[:3])
    except Exception:
        pass
    alpha = 1.0
    try:
        t = float(getattr(m, "transparency", 0.0) or 0.0)
        if math.isfinite(t):
            alpha = max(0.05, min(1.0, 1.0 - t))
    except Exception:
        pass
    rgb = tuple(max(0.0, min(1.0, x)) if math.isfinite(x) else 0.78 for x in rgb)
    return (round(rgb[0], 3), round(rgb[1], 3), round(rgb[2], 3), round(alpha, 3))


def _set(settings, key: str, const: str, value) -> None:
    try:
        settings.set(key, value)
    except Exception:
        settings.set(getattr(settings, const), value)


def process_ifc(ifc_path: Path, glb_path: Path, *, tag_fallback: bool = False) -> ExtractResult:
    import ifcopenshell
    import ifcopenshell.geom
    import ifcopenshell.util.element as ue

    try:
        f = ifcopenshell.open(str(ifc_path))
    except Exception as exc:
        raise IfcInvalid(f"Cannot read IFC file: {exc}") from exc

    storeys = sorted(f.by_type("IfcBuildingStorey"), key=lambda s: (s.Elevation or 0.0))
    levels = [{"name": s.Name or f"Storey {i + 1}", "elevation": float(s.Elevation or 0.0)}
              for i, s in enumerate(storeys)]
    storey_name = {s.id(): (s.Name or f"Storey {i + 1}") for i, s in enumerate(storeys)}

    raw_elements = [e for e in f.by_type("IfcElement") if not any(e.is_a(c) for c in _SKIP_CLASSES)]
    by_gid: dict[str, ExtractedElement] = {}
    parent_of: dict[str, str] = {}
    for el in raw_elements:
        psets = ue.get_psets(el)
        codes_raw = (psets.get(PSET_NAME) or {}).get(PROP_NAME)
        codes = split_codes(str(codes_raw)) if codes_raw else []
        if not codes and tag_fallback and getattr(el, "Tag", None):
            codes = split_codes(el.Tag)
        st = _storey(el, ue)
        agg = ue.get_aggregate(el)
        props, n = {}, 0
        for pset_name, values in psets.items():
            if n >= _MAX_PROPS:
                break
            clean = {k: _json_safe(v) for k, v in values.items() if k != "id"}
            n += len(clean)
            props[pset_name] = clean
        typ = ue.get_type(el)
        item = ExtractedElement(
            global_id=el.GlobalId, ifc_class=el.is_a(), name=(el.Name or "")[:300],
            type_name=((typ.Name if typ else None) or getattr(el, "ObjectType", None) or "")[:300],
            level=storey_name.get(st.id(), "") if st else "", tag=(getattr(el, "Tag", None) or "")[:200],
            parent_global_id=agg.GlobalId if agg is not None and hasattr(agg, "GlobalId") else None,
            ifc_task_codes=codes, properties=props,
        )
        by_gid[item.global_id] = item
        if item.parent_global_id:
            parent_of[item.global_id] = item.parent_global_id

    # parts of an assembly inherit the task code (and level) of their parent
    for gid, item in by_gid.items():
        p, hops = parent_of.get(gid), 0
        while p and hops < 10 and (not item.ifc_task_codes or not item.level):
            parent = by_gid.get(p)
            if parent is None:
                break
            if not item.ifc_task_codes and parent.ifc_task_codes:
                item.ifc_task_codes = list(parent.ifc_task_codes)
            if not item.level and parent.level:
                item.level = parent.level
            p, hops = parent_of.get(p), hops + 1

    result = ExtractResult(schema=f.schema, levels=levels, elements=list(by_gid.values()))

    # ---------- geometry ----------
    settings = ifcopenshell.geom.settings()
    _set(settings, "use-world-coords", "USE_WORLD_COORDS", True)
    _set(settings, "apply-default-materials", "APPLY_DEFAULT_MATERIALS", True)
    with_rep = [e for e in raw_elements if getattr(e, "Representation", None)]
    shapes: list[tuple[str, np.ndarray, np.ndarray, np.ndarray | None, np.ndarray, list]] = []
    if with_rep:
        it = ifcopenshell.geom.iterator(settings, f, max(1, multiprocessing.cpu_count()), include=with_rep)
        if it.initialize():
            while True:
                shape = it.get()
                try:
                    g = shape.geometry
                    verts = np.asarray(g.verts, dtype=np.float64).reshape(-1, 3)
                    faces = np.asarray(g.faces, dtype=np.int64).reshape(-1, 3)
                    normals = np.asarray(g.normals, dtype=np.float64)
                    normals = normals.reshape(-1, 3) if normals.size == verts.size else None
                    mat_ids = np.asarray(g.material_ids, dtype=np.int64)
                    if mat_ids.size != faces.shape[0]:
                        mat_ids = np.zeros(faces.shape[0], dtype=np.int64)
                    mats = [_material_rgba(m) for m in g.materials] or [(0.78, 0.78, 0.78, 1.0)]
                    if verts.size and faces.size:
                        shapes.append((shape.guid, verts, faces, normals, mat_ids, mats))
                except Exception as exc:  # one broken element must not stop the whole model
                    log.warning("geometry_skipped", guid=getattr(shape, "guid", "?"), error=str(exc))
                if not it.next():
                    break

    if not shapes:
        raise IfcInvalid("The IFC file contains no displayable geometry")

    all_v = np.concatenate([s[1] for s in shapes])
    vmin, vmax = all_v.min(axis=0), all_v.max(axis=0)
    cx, cy, base_z = (vmin[0] + vmax[0]) / 2, (vmin[1] + vmax[1]) / 2, vmin[2]

    def to_gltf(v: np.ndarray) -> np.ndarray:  # IFC Z-up → glTF Y-up, centred
        return np.stack([v[:, 0] - cx, v[:, 2] - base_z, -(v[:, 1] - cy)], axis=1).astype(np.float32)

    def norm_gltf(n: np.ndarray) -> np.ndarray:
        return np.stack([n[:, 0], n[:, 2], -n[:, 1]], axis=1).astype(np.float32)

    material_index: dict[tuple, int] = {}
    materials: list[tuple] = []
    nodes: list[MeshNode] = []
    for gid, verts, faces, normals, mat_ids, mats in shapes:
        node = MeshNode(name=gid, extras={"globalId": gid})
        for local_mat in np.unique(mat_ids):
            sel = faces[mat_ids == local_mat]
            used, inverse = np.unique(sel.reshape(-1), return_inverse=True)
            rgba = mats[int(local_mat)] if 0 <= int(local_mat) < len(mats) else mats[0]
            if rgba not in material_index:
                material_index[rgba] = len(materials)
                materials.append(rgba)
            node.primitives.append(Primitive(
                positions=to_gltf(verts[used]),
                normals=norm_gltf(normals[used]) if normals is not None else None,
                indices=inverse.astype(np.uint32),
                material=material_index[rgba],
            ))
        nodes.append(node)
        if gid in by_gid:
            by_gid[gid].has_geometry = True

    result.mesh_count = write_glb(glb_path, nodes, materials, scene_extras={
        "ifcOffset": [float(cx), float(cy), float(base_z)], "upAxis": "Y", "units": "m"})
    log.info("ifc_processed", schema=f.schema, elements=len(result.elements), meshes=result.mesh_count,
             materials=len(materials), levels=len(levels))
    return result
