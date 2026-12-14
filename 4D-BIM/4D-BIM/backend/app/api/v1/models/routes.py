from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.api.v1.common import construction_dep
from app.core.exceptions import NotFound
from app.core.responses import ok
from app.db.session import get_db
from app.modules.auth.models import User
from app.modules.bim import service
from app.modules.bim.schemas import JobOut, ManualLinkIn, ModelCreateIn, ModelVersionOut
from app.modules.constructions import service as constructions
from app.modules.constructions.models import Construction
from app.modules.jobs.models import Job
from app.modules.uploads import service as uploads

router = APIRouter(tags=["models"])


def _mv_out(mv, c: Construction, name: str | None = None) -> ModelVersionOut:
    out = ModelVersionOut.model_validate(mv)
    out.is_active = c.active_model_version_id == mv.id
    out.original_name = name
    return out


@router.get("/constructions/{code}/models")
def list_models(c: Construction = Depends(construction_dep), db: Session = Depends(get_db)):
    return ok([_mv_out(mv, c, name) for mv, name in service.list_versions(db, c)])


@router.post("/constructions/{code}/models", status_code=201)
def create_model(body: ModelCreateIn, c: Construction = Depends(construction_dep),
                 admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    up = uploads.get(db, body.upload_id)
    mv, job = service.create_version(db, c, up, admin)
    return ok({"model": _mv_out(mv, c).model_dump(mode="json"), "job": JobOut.model_validate(job).model_dump(mode="json")})


@router.get("/models/{model_id}")
def get_model(model_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mv = service.get_version(db, model_id)
    c = db.get(Construction, mv.construction_id)
    return ok(_mv_out(mv, c))


@router.post("/models/{model_id}/activate")
def activate_model(model_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    mv = service.get_version(db, model_id)
    c = db.get(Construction, mv.construction_id)
    service.activate(db, c, mv, admin)
    return ok(_mv_out(mv, c))


@router.get("/models/{model_id}/glb-url")
def glb_url(model_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mv = service.get_version(db, model_id)
    c = db.get(Construction, mv.construction_id)
    constructions.get_by_code(db, c.code, user)  # access check
    return ok({"url": service.glb_url(mv), "version_no": mv.version_no})


@router.put("/constructions/{code}/elements/links")
def set_element_links(body: ManualLinkIn, c: Construction = Depends(construction_dep),
                      admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Assign task codes to elements by hand (replaces the IFC codes for them). Empty list = reset."""
    n = service.set_manual_links(db, c, body.global_ids, body.task_codes, admin)
    return ok({"updated": n})


@router.get("/jobs/{job_id}")
def get_job(job_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    job = db.get(Job, job_id)
    if not job:
        raise NotFound("Job not found")
    return ok(JobOut.model_validate(job))
