from datetime import date

from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import Base, IdMixin, TimestampMixin


class Task(IdMixin, TimestampMixin, Base):
    __tablename__ = "tasks"
    __table_args__ = (UniqueConstraint("construction_id", "task_code"),)

    construction_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("constructions.id", ondelete="CASCADE"),
                                                 index=True)
    task_code: Mapped[str] = mapped_column(String(50))          # normalized: trimmed, uppercase
    task_name: Mapped[str] = mapped_column(String(200))
    wbs: Mapped[str] = mapped_column(String(100), default="")
    planned_start: Mapped[date] = mapped_column(Date)
    planned_end: Mapped[date] = mapped_column(Date)
    baseline_start: Mapped[date] = mapped_column(Date)          # first imported plan, never overwritten
    baseline_end: Mapped[date] = mapped_column(Date)
    planned_cost: Mapped[float | None] = mapped_column(Numeric(16, 2))
    contractor: Mapped[str] = mapped_column(String(200), default="")
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    in_current_schedule: Mapped[bool] = mapped_column(Boolean, default=True)
    created_import_id: Mapped[int | None] = mapped_column(BigInteger)
    updated_import_id: Mapped[int | None] = mapped_column(BigInteger)
