from fastapi import APIRouter, Depends

from app.api.deps import get_current_user
from app.api.v1.common import construction_dep
from app.core.responses import ok
from app.modules.analytics import service
from app.modules.auth.models import User
from app.modules.constructions.models import Construction

router = APIRouter(tags=["analytics"])


@router.get("/analytics/config")
def analytics_config(user: User = Depends(get_current_user)):
    return ok(service.client_config())


@router.get("/constructions/{code}/analytics/embed-url")
def embed_url(c: Construction = Depends(construction_dep)):
    return ok({"url": service.embed_url(c)})
