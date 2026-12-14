from datetime import datetime

from pydantic import BaseModel, Field

from app.core.schemas import Id, OptId, Schema


class ModelVersionOut(Schema):
    id: Id
    version_no: int
    upload_id: Id
    status: str
    ifc_schema: str | None = None
    element_count: int
    mesh_count: int
    levels: list | None = None
    diff: dict | None = None
    error: str | None = None
    processed_at: datetime | None = None
    created_at: datetime | None = None
    is_active: bool = False
    original_name: str | None = None


class ModelCreateIn(BaseModel):
    upload_id: Id


class ManualLinkIn(BaseModel):
    global_ids: list[str] = Field(min_length=1, max_length=5000)
    task_codes: list[str] = Field(default_factory=list, max_length=20)
    """Empty list = remove manual links (element goes back to the codes from the IFC)."""


class JobOut(Schema):
    id: Id
    type: str
    status: str
    attempts: int
    error: str | None = None
    construction_id: OptId = None
    created_at: datetime | None = None
    finished_at: datetime | None = None
