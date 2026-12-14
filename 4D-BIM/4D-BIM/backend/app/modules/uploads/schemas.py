from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.core.schemas import Id, Schema


class UploadCreateIn(BaseModel):
    kind: Literal["ifc", "schedule", "progress"]
    filename: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(ge=1)
    content_type: str = Field(default="application/octet-stream", max_length=100)


class UploadOut(Schema):
    id: Id
    kind: str
    original_name: str
    size_bytes: int
    sha256: str
    status: str
    created_at: datetime | None = None


class UploadTargetOut(BaseModel):
    upload: UploadOut
    method: str
    url: str
    headers: dict[str, str]
