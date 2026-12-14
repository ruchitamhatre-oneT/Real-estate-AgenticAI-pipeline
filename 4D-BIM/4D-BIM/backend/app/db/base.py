"""Imports every ORM model so Alembic sees the full metadata."""
from app.db.model_base import Base  # noqa: F401
from app.modules.audit.models import AuditLog  # noqa: F401
from app.modules.auth.models import RefreshToken, User  # noqa: F401
from app.modules.bim.models import Element, ElementTaskCode, ManualTaskLink, ModelVersion  # noqa: F401
from app.modules.constructions.models import Construction  # noqa: F401
from app.modules.imports.models import Import  # noqa: F401
from app.modules.jobs.models import Job  # noqa: F401
from app.modules.progress.models import ProgressReport  # noqa: F401
from app.modules.schedule.models import Task  # noqa: F401
from app.modules.uploads.models import Upload  # noqa: F401
