from sqlalchemy import BigInteger, Boolean, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin

STATUS_DRAFT = "draft"
STATUS_PROCESSING = "processing"
STATUS_READY = "ready"
STATUS_ARCHIVED = "archived"


class Construction(IdMixin, TimestampMixin, Base):
    __tablename__ = "constructions"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    location: Mapped[str] = mapped_column(String(300), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default=STATUS_DRAFT)
    stall_days: Mapped[int] = mapped_column(Integer, default=7)
    late_start_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    task_code_fallback: Mapped[str] = mapped_column(String(20), default="none")  # none | tag
    msp_task_code_field: Mapped[str] = mapped_column(String(50), default="Text1")
    active_model_version_id: Mapped[int | None] = mapped_column(BigInteger)
    created_by: Mapped[int | None] = mapped_column(BigInteger)
