from fastapi import APIRouter

from app.api.v1.analytics.routes import router as analytics
from app.api.v1.audit.routes import router as audit
from app.api.v1.auth.routes import router as auth
from app.api.v1.constructions.routes import router as constructions
from app.api.v1.files.routes import router as files
from app.api.v1.health.routes import router as health
from app.api.v1.imports.routes import router as imports
from app.api.v1.models.routes import router as models
from app.api.v1.status.routes import router as status
from app.api.v1.uploads.routes import router as uploads
from app.api.v1.users.routes import router as users

api_router = APIRouter(prefix="/api/v1")
for r in (health, auth, users, constructions, uploads, models, imports, status, analytics, files, audit):
    api_router.include_router(r)
