from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import settings
from app.core.responses import ok
from app.core.time import today
from app.db.session import engine
from app.integrations.redis_client import get_redis
from app.integrations.storage import get_storage

router = APIRouter(tags=["health"])


@router.get("/health")
def health():
    return ok({"status": "ok", "env": settings.app_env, "today": today().isoformat(),
               "timezone": settings.app_timezone})


@router.get("/ready")
def ready():
    checks = {}
    try:
        with engine.connect() as conn:
            conn.execute(text("select 1"))
        checks["database"] = "ok"
    except Exception as exc:
        checks["database"] = f"error: {type(exc).__name__}"
    try:
        get_redis().ping()
        checks["redis"] = "ok"
    except Exception as exc:
        checks["redis"] = f"error: {type(exc).__name__}"
    try:
        get_storage().list_keys("_health")
        checks["storage"] = "ok"
    except Exception as exc:
        checks["storage"] = f"error: {type(exc).__name__}"
    healthy = all(v == "ok" for v in checks.values())
    body = ok({"status": "ok" if healthy else "degraded", "checks": checks})
    return JSONResponse(body, status_code=200 if healthy else 503)
