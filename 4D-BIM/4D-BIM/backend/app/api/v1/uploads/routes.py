from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.api.v1.common import construction_dep
from app.core.config import settings
from app.core.exceptions import NotFound
from app.core.responses import ok
from app.db.session import get_db
from app.integrations.storage import get_storage
from app.modules.auth.models import User
from app.modules.constructions.models import Construction
from app.modules.uploads import service
from app.modules.uploads.schemas import UploadCreateIn, UploadOut, UploadTargetOut

router = APIRouter(tags=["uploads"])


@router.post("/constructions/{code}/uploads", status_code=201)
def create_upload(body: UploadCreateIn, c: Construction = Depends(construction_dep),
                  admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    up, target = service.create(db, c, body.kind, body.filename, body.size_bytes, admin)
    return ok(UploadTargetOut(upload=UploadOut.model_validate(up), method=target.method, url=target.url,
                              headers=target.headers))


@router.put("/uploads/{upload_id}/content")
async def upload_content(upload_id: int, request: Request, admin: User = Depends(require_admin),
                         db: Session = Depends(get_db)):
    """Local storage only. On AWS the browser PUTs directly to S3 with a presigned URL."""
    if settings.storage_driver != "local":
        raise NotFound()
    up = service.get(db, upload_id)
    up = await service.receive(db, up, request.stream())
    return ok(UploadOut.model_validate(up))


@router.get("/constructions/{code}/uploads")
def list_uploads(kind: str | None = Query(default=None, pattern="^(ifc|schedule|progress)$"),
                 c: Construction = Depends(construction_dep), admin: User = Depends(require_admin),
                 db: Session = Depends(get_db)):
    """Upload history: every file ever uploaded, versioned per type, with its result."""
    return ok(service.history(db, c, kind))


@router.get("/uploads/{upload_id}/download")
def download_upload(upload_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Download the original file exactly as it was uploaded."""
    up = service.get(db, upload_id)
    storage = get_storage()
    path = storage.local_path(up.storage_key)
    if path is not None:
        if not path.is_file():
            raise NotFound("File not found")
        return FileResponse(path, filename=up.original_name, media_type="application/octet-stream")
    return RedirectResponse(storage.download_url(up.storage_key), status_code=307)


@router.post("/uploads/{upload_id}/complete")
def complete_upload(upload_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    up = service.get(db, upload_id)
    return ok(UploadOut.model_validate(service.complete(db, up, admin)))
