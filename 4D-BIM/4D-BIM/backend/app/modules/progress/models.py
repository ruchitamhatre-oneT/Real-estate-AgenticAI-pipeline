from datetime import date

from sqlalchemy import BigInteger, Date, Float, ForeignKey, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin


class ProgressReport(IdMixin, TimestampMixin, Base):
    """Progress history. One row per task per report date."""

    __tablename__ = "progress_reports"
    __table_args__ = (UniqueConstraint("task_id", "report_date"),)

    construction_id: Mapped[int] = mapped_column(BigInteger, index=True)
    task_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("tasks.id", ondelete="CASCADE"), index=True)
    report_date: Mapped[date] = mapped_column(Date)
    percent_complete: Mapped[float] = mapped_column(Float)
    actual_start: Mapped[date | None] = mapped_column(Date)
    actual_end: Mapped[date | None] = mapped_column(Date)
    actual_cost: Mapped[float | None] = mapped_column(Numeric(16, 2))
    remarks: Mapped[str] = mapped_column(Text, default="")
    reported_by: Mapped[str] = mapped_column(String(200), default="")
    import_id: Mapped[int | None] = mapped_column(BigInteger)
