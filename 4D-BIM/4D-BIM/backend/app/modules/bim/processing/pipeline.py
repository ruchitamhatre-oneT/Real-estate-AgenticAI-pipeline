"""process_model job: IFC → GLB + elements in the database → model version becomes active."""
import json
import tempfile
from pathlib import Path

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.core.ids import generate_id
from app.core.logging import get_logger
from app.core.time import utcnow
from app.integrations.storage import get_storage
from app.integrations.storage.keys import elements_key, glb_key
from app.modules.bim.models import MV_FAILED, MV_READY, Element, ElementTaskCode, ModelVersion
from app.modules.bim.processing.extract import IfcInvalid, process_ifc
from app.modules.constructions import service as constructions
from app.modules.constructions.models import Construction
from app.modules.uploads.models import Upload

log = get_logger(__name__)


class PermanentJobError(Exception):
    """Do not retry (bad input)."""


def process_model(db: Session, payload: dict) -> dict:
    mv = db.get(ModelVersion, int(payload["model_version_id"]))
    if mv is None:
        raise PermanentJobError("Model version not found")
    c = db.get(Construction, mv.construction_id)
    up = db.get(Upload, mv.upload_id)
    storage = get_storage()

    with tempfile.TemporaryDirectory(prefix="bim4d-") as tmp:
        ifc_path, glb_path = Path(tmp) / "model.ifc", Path(tmp) / "model.glb"
        storage.download_to(up.storage_key, ifc_path)
        try:
            result = process_ifc(ifc_path, glb_path, tag_fallback=c.task_code_fallback == "tag")
        except IfcInvalid as exc:
            raise PermanentJobError(str(exc)) from exc
        g_key, e_key = glb_key(c.code, mv.version_no), elements_key(c.code, mv.version_no)
        storage.put_file(g_key, glb_path, "model/gltf-binary")
        storage.put_bytes(e_key, json.dumps([e.__dict__ for e in result.elements]).encode("utf-8"),
                          "application/json")

    # idempotent: replace any rows from a previous attempt
    db.execute(delete(Element).where(Element.model_version_id == mv.id))
    el_rows, code_rows = [], []
    for e in result.elements:
        eid = generate_id()
        el_rows.append({"id": eid, "model_version_id": mv.id, "construction_id": c.id, "global_id": e.global_id,
                        "ifc_class": e.ifc_class, "name": e.name, "type_name": e.type_name, "level": e.level,
                        "tag": e.tag, "has_geometry": e.has_geometry, "parent_global_id": e.parent_global_id,
                        "ifc_task_codes": e.ifc_task_codes, "properties": e.properties})
        for code in e.ifc_task_codes:
            code_rows.append({"id": generate_id(), "element_id": eid, "model_version_id": mv.id,
                              "construction_id": c.id, "task_code": code})
    for i in range(0, len(el_rows), 1000):
        db.execute(insert(Element), el_rows[i:i + 1000])
    for i in range(0, len(code_rows), 2000):
        db.execute(insert(ElementTaskCode), code_rows[i:i + 2000])

    # GlobalId diff against the previous processed version
    prev = db.scalars(select(ModelVersion).where(
        ModelVersion.construction_id == c.id, ModelVersion.status == MV_READY,
        ModelVersion.version_no < mv.version_no).order_by(ModelVersion.version_no.desc())).first()
    diff = None
    if prev:
        old = set(db.scalars(select(Element.global_id).where(Element.model_version_id == prev.id,
                                                             Element.has_geometry.is_(True))).all())
        new = {e.global_id for e in result.elements if e.has_geometry}
        added, removed = sorted(new - old), sorted(old - new)
        diff = {"previous_version_no": prev.version_no, "added": len(added), "removed": len(removed),
                "kept": len(new & old), "added_ids": added[:200], "removed_ids": removed[:200]}

    mv.status, mv.error = MV_READY, None
    mv.glb_key, mv.elements_key = g_key, e_key
    mv.ifc_schema, mv.levels, mv.diff = result.schema, result.levels, diff
    mv.element_count = sum(1 for e in result.elements if e.has_geometry)
    mv.mesh_count = result.mesh_count
    mv.processed_at = utcnow()
    c.active_model_version_id = mv.id
    constructions.refresh_status(db, c)
    db.commit()
    coded = sum(1 for e in result.elements if e.has_geometry and e.ifc_task_codes)
    log.info("model_ready", construction=c.code, version=mv.version_no, elements=mv.element_count,
             with_task_code=coded)
    return {"elements": mv.element_count, "with_task_code": coded}


def on_process_model_failed(db: Session, payload: dict, error: str) -> None:
    mv = db.get(ModelVersion, int(payload["model_version_id"]))
    if mv is None:
        return
    mv.status, mv.error = MV_FAILED, error[:2000]
    c = db.get(Construction, mv.construction_id)
    if c:
        constructions.refresh_status(db, c)
    db.commit()
