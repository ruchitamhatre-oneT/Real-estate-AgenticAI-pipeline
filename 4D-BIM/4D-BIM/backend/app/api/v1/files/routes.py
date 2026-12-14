"""Local storage only: authenticated file download (GLB for the viewer)."""
from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.exceptions import Forbidden, NotFound
from app.integrations.storage import get_storage
from app.modules.auth.models import ROLE_ADMIN, User

router = APIRouter(tags=["files"])

_TYPES = {".glb": "model/gltf-binary", ".json": "application/json", ".csv": "text/csv",
          ".ifc": "application/x-step", ".xml": "application/xml", ".xer": "text/plain"}


@router.get("/files/{key:path}")
def get_file(key: str, user: User = Depends(get_current_user)):
    if settings.storage_driver != "local":
        raise NotFound()
    parts = key.split("/")
    if user.role != ROLE_ADMIN and (len(parts) < 3 or parts[1] != "processed"):
        raise Forbidden()
    path = get_storage().local_path(key)
    if path is None or not path.is_file():
        raise NotFound("File not found")
    ext = path.suffix.lower()
    headers = {"Cache-Control": "private, max-age=86400, immutable"} if "/processed/" in key else {}
    return FileResponse(path, media_type=_TYPES.get(ext, "application/octet-stream"), headers=headers,
                        filename=path.name if ext not in (".glb", ".json") else None)
