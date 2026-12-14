from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.exceptions import Conflict, NotFound, ValidationFailed
from app.integrations.storage import get_storage
from app.modules.audit import service as audit
from app.modules.auth.models import User
from app.modules.bim.models import MV_PROCESSING, MV_READY, Element, ManualTaskLink, ModelVersion
from app.modules.constructions import service as constructions
from app.modules.constructions.models import Construction
from app.modules.jobs import service as jobs
from app.modules.jobs.models import Job
from app.modules.schedule.models import Task
from app.modules.uploads.models import KIND_IFC, Upload
from app.utils.codes import TASK_CODE_RE, normalize_code


def create_version(db: Session, c: Construction, up: Upload, actor: User | None) -> tuple[ModelVersion, Job]:
    if up.construction_id != c.id or up.kind != KIND_IFC:
        raise ValidationFailed("Upload is not an IFC file of this construction")
    if up.status != "uploaded":
        raise ValidationFailed("Upload is not complete")
    if db.scalars(select(ModelVersion).where(ModelVersion.upload_id == up.id)).first():
        raise Conflict("A model version already exists for this upload")
    next_no = (db.scalar(select(func.max(ModelVersion.version_no)).where(ModelVersion.construction_id == c.id))
               or 0) + 1
    mv = ModelVersion(construction_id=c.id, version_no=next_no, upload_id=up.id, status=MV_PROCESSING,
                      created_by=actor.id if actor else None)
    db.add(mv)
    db.flush()
    job = jobs.enqueue(db, "process_model", {"model_version_id": str(mv.id)}, construction_id=c.id)
    constructions.refresh_status(db, c)
    audit.record(db, actor=actor, action="model.create", entity="model_version", entity_id=mv.id,
                 construction_id=c.id, after={"version_no": next_no, "file": up.original_name})
    db.commit()
    jobs.notify(job)
    return mv, job


def list_versions(db: Session, c: Construction) -> list[tuple[ModelVersion, str]]:
    rows = db.execute(
        select(ModelVersion, Upload.original_name).join(Upload, Upload.id == ModelVersion.upload_id)
        .where(ModelVersion.construction_id == c.id).order_by(ModelVersion.version_no.desc())
    ).all()
    return [(mv, name) for mv, name in rows]


def get_version(db: Session, version_id: int) -> ModelVersion:
    mv = db.get(ModelVersion, version_id)
    if not mv:
        raise NotFound("Model version not found")
    return mv


def active_version(db: Session, c: Construction) -> ModelVersion | None:
    return db.get(ModelVersion, c.active_model_version_id) if c.active_model_version_id else None


def activate(db: Session, c: Construction, mv: ModelVersion, actor: User) -> None:
    if mv.construction_id != c.id:
        raise NotFound("Model version not found")
    if mv.status != MV_READY:
        raise ValidationFailed("Only a processed model version can be activated")
    before = {"active_model_version_id": str(c.active_model_version_id or "")}
    c.active_model_version_id = mv.id
    constructions.refresh_status(db, c)
    audit.record(db, actor=actor, action="model.activate", entity="model_version", entity_id=mv.id,
                 construction_id=c.id, before=before, after={"active_model_version_id": str(mv.id)})
    db.commit()


def glb_url(mv: ModelVersion) -> str:
    if mv.status != MV_READY or not mv.glb_key:
        raise NotFound("The 3D model is not ready yet")
    return get_storage().download_url(mv.glb_key)


def set_manual_links(db: Session, c: Construction, global_ids: list[str], task_codes: list[str],
                     actor: User) -> int:
    codes = []
    for raw in task_codes:
        code = normalize_code(raw)
        if not TASK_CODE_RE.match(code):
            raise ValidationFailed(f"Invalid task code: {raw}")
        if code not in codes:
            codes.append(code)
    if codes:
        known = set(db.scalars(select(Task.task_code).where(Task.construction_id == c.id,
                                                            Task.task_code.in_(codes))).all())
        missing = [x for x in codes if x not in known]
        if missing:
            raise ValidationFailed("Unknown task code(s): " + ", ".join(missing))
    gids = list(dict.fromkeys(g.strip() for g in global_ids if g.strip()))
    if c.active_model_version_id:
        found = set(db.scalars(select(Element.global_id).where(
            Element.model_version_id == c.active_model_version_id, Element.global_id.in_(gids))).all())
        unknown = [g for g in gids if g not in found]
        if unknown:
            raise ValidationFailed(f"{len(unknown)} element(s) not found in the active model")

    db.execute(delete(ManualTaskLink).where(ManualTaskLink.construction_id == c.id,
                                            ManualTaskLink.global_id.in_(gids)))
    for g in gids:
        for code in codes:
            db.add(ManualTaskLink(construction_id=c.id, global_id=g, task_code=code, created_by=actor.id))
    audit.record(db, actor=actor, action="element.link" if codes else "element.unlink", entity="element",
                 entity_id=gids[0] if len(gids) == 1 else f"{len(gids)} elements", construction_id=c.id,
                 after={"global_ids": gids[:200], "task_codes": codes})
    db.commit()
    return len(gids)
