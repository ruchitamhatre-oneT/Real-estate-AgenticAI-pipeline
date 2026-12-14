from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin

IMPORT_PREVIEW = "preview"
IMPORT_CONFIRMED = "confirmed"
IMPORT_DISCARDED = "discarded"
IMPORT_FAILED = "failed"


class Import(IdMixin, TimestampMixin, Base):
    __tablename__ = "imports"

    construction_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("constructions.id", ondelete="CASCADE"),
                                                 index=True)
    kind: Mapped[str] = mapped_column(String(20))            # schedule | progress
    upload_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("uploads.id"))
    format: Mapped[str] = mapped_column(String(20))          # csv | msp_xml | p6_xer
    status: Mapped[str] = mapped_column(String(20), default=IMPORT_PREVIEW)
    counts: Mapped[dict] = mapped_column(JSONB, default=dict)
    errors: Mapped[list] = mapped_column(JSONB, default=list)
    warnings: Mapped[list] = mapped_column(JSONB, default=list)
    changes: Mapped[list] = mapped_column(JSONB, default=list)   # per-row action for the preview
    payload: Mapped[dict] = mapped_column(JSONB, default=dict)   # normalized rows applied on confirm
    created_by: Mapped[int | None] = mapped_column(BigInteger)
    confirmed_by: Mapped[int | None] = mapped_column(BigInteger)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
