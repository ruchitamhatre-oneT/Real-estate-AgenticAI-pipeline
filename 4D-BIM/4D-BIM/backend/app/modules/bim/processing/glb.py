"""Minimal glTF 2.0 binary (GLB) writer.

One node per IFC element: node.name = GlobalId and node.extras.globalId = GlobalId, so the viewer can
map every clicked mesh back to the element. One primitive per material (keeps original IFC colors).
"""
import json
import struct
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

_FLOAT, _USHORT, _UINT = 5126, 5123, 5125
_ARRAY_BUFFER, _ELEMENT_ARRAY_BUFFER = 34962, 34963


@dataclass
class Primitive:
    positions: np.ndarray        # (n, 3) float32, glTF axes (Y up)
    normals: np.ndarray | None   # (n, 3) float32
    indices: np.ndarray          # (m,) uint32
    material: int


@dataclass
class MeshNode:
    name: str
    primitives: list[Primitive] = field(default_factory=list)
    extras: dict = field(default_factory=dict)


class _Buffer:
    def __init__(self):
        self.data = bytearray()
        self.views: list[dict] = []
        self.accessors: list[dict] = []

    def _view(self, raw: bytes, target: int) -> int:
        while len(self.data) % 4:
            self.data.append(0)
        self.views.append({"buffer": 0, "byteOffset": len(self.data), "byteLength": len(raw), "target": target})
        self.data.extend(raw)
        return len(self.views) - 1

    def vec3(self, arr: np.ndarray) -> int:
        arr = np.ascontiguousarray(arr, dtype=np.float32)
        view = self._view(arr.tobytes(), _ARRAY_BUFFER)
        self.accessors.append({"bufferView": view, "componentType": _FLOAT, "count": int(arr.shape[0]),
                               "type": "VEC3", "min": arr.min(axis=0).tolist(), "max": arr.max(axis=0).tolist()})
        return len(self.accessors) - 1

    def indices(self, arr: np.ndarray, vertex_count: int) -> int:
        if vertex_count < 65536:
            arr, ctype = np.ascontiguousarray(arr, dtype=np.uint16), _USHORT
        else:
            arr, ctype = np.ascontiguousarray(arr, dtype=np.uint32), _UINT
        view = self._view(arr.tobytes(), _ELEMENT_ARRAY_BUFFER)
        self.accessors.append({"bufferView": view, "componentType": ctype, "count": int(arr.shape[0]),
                               "type": "SCALAR"})
        return len(self.accessors) - 1


def write_glb(path: Path, nodes: list[MeshNode], materials: list[tuple[float, float, float, float]],
              scene_extras: dict | None = None) -> int:
    buf = _Buffer()
    gl_nodes, gl_meshes = [], []
    for node in nodes:
        prims = []
        for p in node.primitives:
            if p.positions.shape[0] == 0 or p.indices.shape[0] == 0:
                continue
            attrs = {"POSITION": buf.vec3(p.positions)}
            if p.normals is not None and p.normals.shape == p.positions.shape:
                attrs["NORMAL"] = buf.vec3(p.normals)
            prims.append({"attributes": attrs, "indices": buf.indices(p.indices, p.positions.shape[0]),
                          "material": p.material, "mode": 4})
        if not prims:
            continue
        gl_meshes.append({"name": node.name, "primitives": prims})
        gl_nodes.append({"name": node.name, "mesh": len(gl_meshes) - 1, "extras": node.extras})

    gl_materials = []
    for r, g, b, a in materials:
        m = {"pbrMetallicRoughness": {"baseColorFactor": [r, g, b, a], "metallicFactor": 0.0,
                                      "roughnessFactor": 0.85},
             "doubleSided": True}
        if a < 0.999:
            m["alphaMode"] = "BLEND"
        gl_materials.append(m)

    while len(buf.data) % 4:
        buf.data.append(0)
    doc = {
        "asset": {"version": "2.0", "generator": "bim4d-worker"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(gl_nodes))), "extras": scene_extras or {}}],
        "nodes": gl_nodes,
        "meshes": gl_meshes,
        "materials": gl_materials or [{"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.8, 0.8, 1]}}],
        "accessors": buf.accessors,
        "bufferViews": buf.views,
        "buffers": [{"byteLength": len(buf.data)}],
    }
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_bytes = bytes(buf.data)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)
    return len(gl_nodes)
