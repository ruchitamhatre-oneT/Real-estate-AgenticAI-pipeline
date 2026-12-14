from datetime import datetime

from pydantic import BaseModel, Field

from app.core.schemas import Id, OptId, Schema


class ConstructionCreateIn(BaseModel):
    code: str = Field(min_length=2, max_length=50, description="lowercase letters, digits, - and _")
    name: str = Field(min_length=1, max_length=200)
    location: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=5000)
    stall_days: int = Field(default=7, ge=1, le=90)


class ConstructionUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    location: str | None = Field(default=None, max_length=300)
    description: str | None = Field(default=None, max_length=5000)
    stall_days: int | None = Field(default=None, ge=1, le=90)
    late_start_enabled: bool | None = None
    task_code_fallback: str | None = Field(default=None, pattern="^(none|tag)$")
    msp_task_code_field: str | None = Field(default=None, max_length=50)


class ConstructionOut(Schema):
    id: Id
    code: str
    name: str
    location: str
    description: str
    status: str
    stall_days: int
    late_start_enabled: bool
    task_code_fallback: str
    msp_task_code_field: str
    active_model_version_id: OptId = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
