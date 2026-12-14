from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.api.v1.common import construction_dep
from app.core.config import settings
from app.core.responses import ok
from app.db.session import get_db
from app.modules.auth.models import User
from app.modules.constructions.models import Construction
from app.modules.imports import service
from app.modules.imports.schemas import ImportCreateIn, ImportOut, ImportSummaryOut
from app.modules.jobs import service as jobs
from app.modules.uploads import service as uploads
from app.modules.uploads.models import Upload
from app.utils.csvsafe import to_csv

router = APIRouter(tags=["imports"])


def _out(db: Session, imp) -> ImportOut:
    out = ImportOut.model_validate(imp)
    up = db.get(Upload, imp.upload_id)
    out.original_name = up.original_name if up else None
    return out


@router.get("/constructions/{code}/imports")
def list_imports(c: Construction = Depends(construction_dep), admin: User = Depends(require_admin),
                 db: Session = Depends(get_db)):
    items = []
    for imp, name in service.list_imports(db, c):
        s = ImportSummaryOut.model_validate(imp)
        s.original_name = name
        items.append(s)
    return ok(items)


@router.post("/constructions/{code}/imports", status_code=201)
def create_import(body: ImportCreateIn, c: Construction = Depends(construction_dep),
                  admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    up = uploads.get(db, body.upload_id)
    return ok(_out(db, service.create_import(db, c, up, body.kind, admin)))


@router.get("/imports/{import_id}")
def get_import(import_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return ok(_out(db, service.get(db, import_id)))


@router.post("/imports/{import_id}/confirm")
def confirm_import(import_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    imp = service.confirm(db, service.get(db, import_id), admin)
    if settings.analytics_driver == "quicksight":
        job = jobs.enqueue(db, "export_analytics", {"construction_id": str(imp.construction_id)},
                           imp.construction_id)
        db.commit()
        jobs.notify(job)
    return ok(_out(db, imp))


@router.post("/imports/{import_id}/discard")
def discard_import(import_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return ok(_out(db, service.discard(db, service.get(db, import_id), admin)))


@router.get("/imports/{import_id}/errors.csv")
def import_errors_csv(import_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    imp = service.get(db, import_id)
    rows = [["error", e.get("row"), e.get("column"), e.get("message")] for e in imp.errors] + \
           [["warning", w.get("row"), w.get("column"), w.get("message")] for w in imp.warnings]
    return Response(to_csv(["type", "row", "column", "message"], rows), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="import-{imp.id}-issues.csv"'})
