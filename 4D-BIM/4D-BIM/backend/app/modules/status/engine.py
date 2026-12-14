"""Construction status rules (single source of truth). Pure functions: no database, no I/O.

Task status on date D, with P = % of the latest report on or before D:
  1 completed    P >= 100
  2 stalled      0 < P < 100 and no increase of % for more than stall_days
  3 delayed      P < 100 and D > planned_end
  4 late_start   P = 0 and D > planned_start            (rule can be switched off)
  5 in_progress  P > 0  (or late-start rule off and D > planned_start)
  6 not_started  P = 0 and D <= planned_start
"""
from dataclasses import dataclass, field
from datetime import date, timedelta

COMPLETED = "completed"
STALLED = "stalled"
DELAYED = "delayed"
LATE_START = "late_start"
IN_PROGRESS = "in_progress"
NOT_STARTED = "not_started"
NO_LINK = "no_link"

STATUSES = [COMPLETED, IN_PROGRESS, DELAYED, STALLED, LATE_START, NOT_STARTED, NO_LINK]

# Higher = needs more attention. Used to combine several tasks on one element.
SEVERITY = {COMPLETED: 0, NOT_STARTED: 1, IN_PROGRESS: 2, LATE_START: 3, DELAYED: 4, STALLED: 5}

STATUS_META = {
    COMPLETED: {"label": "Completed", "color": "#22C55E"},
    IN_PROGRESS: {"label": "In progress", "color": "#3B82F6"},
    DELAYED: {"label": "Delayed", "color": "#EF4444"},
    STALLED: {"label": "Stalled", "color": "#F97316"},
    LATE_START: {"label": "Late start", "color": "#F9A8D4"},
    NOT_STARTED: {"label": "Not started", "color": "#9CA3AF"},
    NO_LINK: {"label": "No schedule link", "color": "#E5E7EB"},
}


@dataclass(frozen=True)
class Report:
    date: date
    pct: float
    actual_start: date | None = None
    actual_end: date | None = None
    actual_cost: float | None = None
    remarks: str = ""


@dataclass
class TaskData:
    code: str
    planned_start: date
    planned_end: date
    reports: list[Report] = field(default_factory=list)  # sorted by date
    planned_cost: float | None = None

    @property
    def duration_days(self) -> int:
        return max(1, (self.planned_end - self.planned_start).days + 1)


@dataclass(frozen=True)
class Rules:
    stall_days: int = 7
    late_start_enabled: bool = True


@dataclass
class TaskState:
    status: str
    pct: float
    planned_pct: float
    last_report: Report | None
    last_change_date: date | None
    actual_start: date | None
    actual_end: date | None
    days_finish_variance: int | None = None   # completed: actual_end - planned_end (+ late, - early)
    days_overdue: int | None = None           # D - planned_end when past end and not complete
    days_stalled: int | None = None           # D - last_change_date when stalled
    days_to_start: int | None = None          # planned_start - D when not started
    days_left: int | None = None              # planned_end - D while in progress
    days_late_start: int | None = None        # D - planned_start for late start
    actual_cost: float | None = None


def planned_percent(t: TaskData, d: date) -> float:
    if d < t.planned_start:
        return 0.0
    if d >= t.planned_end:
        return 100.0
    return round(((d - t.planned_start).days + 1) / t.duration_days * 100, 1)


def task_state(t: TaskData, d: date, rules: Rules) -> TaskState:
    upto = [r for r in t.reports if r.date <= d]
    last = upto[-1] if upto else None
    pct = min(100.0, max(0.0, last.pct)) if last else 0.0

    last_change, prev = None, 0.0
    for r in upto:
        if r.pct > prev:
            last_change = r.date
        prev = r.pct

    actual_start = next((r.actual_start for r in upto if r.actual_start), None) or \
        next((r.date for r in upto if r.pct > 0), None)
    actual_end = None
    if pct >= 100 and last:
        actual_end = last.actual_end or next((r.date for r in upto if r.pct >= 100), last.date)
    actual_cost = next((r.actual_cost for r in reversed(upto) if r.actual_cost is not None), None)

    s = TaskState(status=NOT_STARTED, pct=pct, planned_pct=planned_percent(t, d), last_report=last,
                  last_change_date=last_change, actual_start=actual_start, actual_end=actual_end,
                  actual_cost=actual_cost)

    if pct >= 100:
        s.status = COMPLETED
        s.days_finish_variance = (actual_end - t.planned_end).days if actual_end else None
    elif pct > 0 and last_change and (d - last_change).days > rules.stall_days:
        s.status = STALLED
        s.days_stalled = (d - last_change).days
        if d > t.planned_end:
            s.days_overdue = (d - t.planned_end).days
    elif d > t.planned_end:
        s.status = DELAYED
        s.days_overdue = (d - t.planned_end).days
    elif pct == 0 and d > t.planned_start:
        if rules.late_start_enabled:
            s.status = LATE_START
            s.days_late_start = (d - t.planned_start).days
        else:
            s.status = IN_PROGRESS
            s.days_left = (t.planned_end - d).days
    elif pct > 0:
        s.status = IN_PROGRESS
        s.days_left = (t.planned_end - d).days
    else:
        s.status = NOT_STARTED
        s.days_to_start = (t.planned_start - d).days
    return s


def combine(states: list[tuple[TaskData, TaskState]]) -> tuple[str, float]:
    """Status and % of an element that belongs to several tasks.
    % = average weighted by planned duration; status = the most severe unfinished status."""
    if not states:
        return NO_LINK, 0.0
    total_w = sum(t.duration_days for t, _ in states)
    pct = round(sum(t.duration_days * s.pct for t, s in states) / total_w, 1)
    open_states = [s for _, s in states if s.status != COMPLETED]
    if not open_states:
        return COMPLETED, 100.0
    worst = max(open_states, key=lambda s: SEVERITY[s.status]).status
    if worst == NOT_STARTED and (len(open_states) < len(states) or pct > 0):
        worst = IN_PROGRESS
    return worst, pct


# ---------------------------------------------------------------- timeline
def change_dates(t: TaskData, rules: Rules) -> set[date]:
    """Dates on which the status of a task can change. Between them the status is constant."""
    one = timedelta(days=1)
    dates = {t.planned_start, t.planned_start + one, t.planned_end + one}
    for r in t.reports:
        dates.add(r.date)
        if r.pct > 0:
            dates.add(r.date + timedelta(days=rules.stall_days + 1))
    return dates


def segments_for(points: list[date], fn) -> list[dict]:
    """fn(date) -> (status, pct). Returns [{from, status, pct}] with consecutive duplicates merged."""
    out: list[dict] = []
    for d in sorted(points):
        status, pct = fn(d)
        pct = round(pct, 1)
        if out and out[-1]["status"] == status and out[-1]["pct"] == pct:
            continue
        out.append({"from": d.isoformat(), "status": status, "pct": pct})
    return out


def task_segments(t: TaskData, rules: Rules, start: date) -> list[dict]:
    points = {start} | {d for d in change_dates(t, rules) if d >= start}

    def fn(d):
        s = task_state(t, d, rules)
        return s.status, s.pct

    return segments_for(list(points), fn)


def group_segments(tasks: list[TaskData], rules: Rules, start: date) -> list[dict]:
    points = {start}
    for t in tasks:
        points |= {d for d in change_dates(t, rules) if d >= start}

    def fn(d):
        return combine([(t, task_state(t, d, rules)) for t in tasks])

    return segments_for(list(points), fn)
