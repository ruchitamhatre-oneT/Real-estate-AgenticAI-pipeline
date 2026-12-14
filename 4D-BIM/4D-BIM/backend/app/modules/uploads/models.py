from sqlalchemy import BigInteger, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin

KIND_IFC = "ifc"
KIND_SCHEDULE = "schedule"
KIND_PROGRESS = "progress"
KINDS = (KIND_IFC, KIND_SCHEDULE, KIND_PROGRESS)


class Upload(IdMixin, TimestampMixin, Base):
    __tablename__ = "uploads"

    construction_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("constructions.id", ondelete="CASCADE"),
                                                 index=True)
    kind: Mapped[str] = mapped_column(String(20))
    storage_key: Mapped[str] = mapped_column(String(500), unique=True)
    original_name: Mapped[str] = mapped_column(String(255))
    size_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    sha256: Mapped[str] = mapped_column(String(64), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending | uploaded
    uploaded_by: Mapped[int | None] = mapped_column(BigInteger)
