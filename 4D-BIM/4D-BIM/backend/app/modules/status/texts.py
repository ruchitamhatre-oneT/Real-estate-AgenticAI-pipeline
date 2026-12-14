"""Human-readable status sentences."""
from datetime import date

from app.modules.status.engine import (COMPLETED, DELAYED, IN_PROGRESS, LATE_START, NO_LINK, NOT_STARTED, STALLED,
                                       TaskData, TaskState)


def fmt(d: date | None) -> str:
    return d.strftime("%d %b %Y") if d else "-"


def _days(n: int) -> str:
    return f"{n} day" if abs(n) == 1 else f"{n} days"


def _pct(p: float) -> str:
    return f"{p:g}%"


def task_sentence(t: TaskData, s: TaskState) -> str:
    if s.status == COMPLETED:
        v = s.days_finish_variance
        when = f"Completed on {fmt(s.actual_end)}"
        if v is None:
            return when
        if v > 0:
            return f"{when}, {_days(v)} late (planned {fmt(t.planned_end)})"
        if v < 0:
            return f"{when}, {_days(-v)} early (planned {fmt(t.planned_end)})"
        return f"{when}, on time"
    if s.status == STALLED:
        text = f"No progress for {_days(s.days_stalled or 0)} (last increase {fmt(s.last_change_date)}), " \
               f"{_pct(s.pct)} complete"
        if s.days_overdue:
            text += f", overdue by {_days(s.days_overdue)}"
        return text
    if s.status == DELAYED:
        return f"Delayed by {_days(s.days_overdue or 0)}, {_pct(s.pct)} complete, planned finish {fmt(t.planned_end)}"
    if s.status == LATE_START:
        return f"Not started yet, planned start was {fmt(t.planned_start)} ({_days(s.days_late_start or 0)} ago)"
    if s.status == IN_PROGRESS:
        left = s.days_left if s.days_left is not None else 0
        text = f"{_pct(s.pct)} complete, finish planned {fmt(t.planned_end)} ({_days(left)} left)"
        if s.planned_pct - s.pct >= 10:
            text += f", behind plan ({_pct(s.planned_pct)} planned)"
        elif s.pct - s.planned_pct >= 10:
            text += f", ahead of plan ({_pct(s.planned_pct)} planned)"
        return text
    if s.status == NOT_STARTED:
        return f"Starts {fmt(t.planned_start)} (in {_days(s.days_to_start or 0)})"
    return ""


def combined_sentence(status: str, pct: float, task_count: int) -> str:
    if status == NO_LINK:
        return "This element is not linked to any schedule task"
    if task_count <= 1:
        return ""
    return f"{task_count} tasks, {_pct(pct)} complete overall"
