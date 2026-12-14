from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.core.schemas import Id, OptId, Schema


class ImportCreateIn(BaseModel):
    kind: Literal["schedule", "progress"]
    upload_id: Id


class ImportOut(Schema):
    id: Id
    kind: str
    format: str
    status: str
    counts: dict
    errors: list
    warnings: list
    changes: list
    upload_id: Id
    original_name: str | None = None
    created_by: OptId = None
    confirmed_by: OptId = None
    confirmed_at: datetime | None = None
    created_at: datetime | None = None


class ImportSummaryOut(Schema):
    id: Id
    kind: str
    format: str
    status: str
    counts: dict
    original_name: str | None = None
    created_at: datetime | None = None
    confirmed_at: datetime | None = None
