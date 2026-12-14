from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin

MV_PROCESSING = "processing"
MV_READY = "ready"
MV_FAILED = "failed"


class ModelVersion(IdMixin, TimestampMixin, Base):
    __tablename__ = "model_versions"
    __table_args__ = (UniqueConstraint("construction_id", "version_no"),)

    construction_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("constructions.id", ondelete="CASCADE"),
                                                 index=True)
    version_no: Mapped[int] = mapped_column(Integer)
    upload_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("uploads.id"))
    status: Mapped[str] = mapped_column(String(20), default=MV_PROCESSING)
    glb_key: Mapped[str | None] = mapped_column(String(500))
    elements_key: Mapped[str | None] = mapped_column(String(500))
    ifc_schema: Mapped[str | None] = mapped_column(String(20))
    element_count: Mapped[int] = mapped_column(Integer, default=0)
    mesh_count: Mapped[int] = mapped_column(Integer, default=0)
    levels: Mapped[list | None] = mapped_column(JSONB)       # [{name, elevation}] ordered bottom → top
    diff: Mapped[dict | None] = mapped_column(JSONB)         # GlobalId changes vs previous version
    error: Mapped[str | None] = mapped_column(Text)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(BigInteger)


class Element(IdMixin, Base):
    __tablename__ = "elements"
    __table_args__ = (UniqueConstraint("model_version_id", "global_id"),)

    model_version_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("model_versions.id", ondelete="CASCADE"),
                                                  index=True)
    construction_id: Mapped[int] = mapped_column(BigInteger, index=True)
    global_id: Mapped[str] = mapped_column(String(64))
    ifc_class: Mapped[str] = mapped_column(String(80))
    name: Mapped[str] = mapped_column(String(300), default="")
    type_name: Mapped[str] = mapped_column(String(300), default="")
    level: Mapped[str] = mapped_column(String(200), default="")
    tag: Mapped[str] = mapped_column(String(200), default="")
    has_geometry: Mapped[bool] = mapped_column(Boolean, default=False)
    parent_global_id: Mapped[str | None] = mapped_column(String(64))
    ifc_task_codes: Mapped[list] = mapped_column(JSONB, default=list)  # codes exactly as read from the IFC
    properties: Mapped[dict] = mapped_column(JSONB, default=dict)


class ElementTaskCode(IdMixin, Base):
    """Normalized task codes per element (from the IFC). Linking to tasks is a join on task_code."""

    __tablename__ = "element_task_codes"
    __table_args__ = (Index("ix_etc_construction_code", "construction_id", "task_code"),)

    element_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("elements.id", ondelete="CASCADE"), index=True)
    model_version_id: Mapped[int] = mapped_column(BigInteger, index=True)
    construction_id: Mapped[int] = mapped_column(BigInteger)
    task_code: Mapped[str] = mapped_column(String(50))


class ManualTaskLink(IdMixin, TimestampMixin, Base):
    """Admin-assigned task codes for an element. When present they replace the IFC codes for that
    element. Keyed on GlobalId so they survive new model versions."""

    __tablename__ = "manual_task_links"
    __table_args__ = (UniqueConstraint("construction_id", "global_id", "task_code"),)

    construction_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("constructions.id", ondelete="CASCADE"),
                                                 index=True)
    global_id: Mapped[str] = mapped_column(String(64))
    task_code: Mapped[str] = mapped_column(String(50))
    created_by: Mapped[int | None] = mapped_column(BigInteger)
