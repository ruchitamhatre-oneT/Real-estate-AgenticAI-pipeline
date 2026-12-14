"""KPIs and chart data for the built-in dashboard (and the constructions list summary)."""
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.modules.constructions.models import Construction
from app.modules.matching.service import load_elements
from app.modules.status import engine
from app.modules.status.engine import STATUS_META, STATUSES
from app.modules.status.service import _active_levels, date_range, load_tasks, rules_for, state_dict, task_dict


def _weighted(items: list[tuple[engine.TaskData, float]]) -> float:
    total = sum(t.duration_days for t, _ in items)
    return round(sum(t.duration_days * p for t, p in items) / total, 1) if total else 0.0


def _ordered_levels(db: Session, c: Construction, by_level: dict) -> list[str]:
    order = [lv["name"] for lv in (_active_levels(db, c) or [])]
    known = [lv for lv in order if lv in by_level]
    return known + sorted(lv for lv in by_level if lv not in order)


def summary(db: Session, c: Construction, as_of: date) -> dict:
    """Small summary used on the constructions list."""
    tasks, data, _ = load_tasks(db, c)
    rules = rules_for(c)
    counts = {s: 0 for s in STATUSES if s != engine.NO_LINK}
    actual, planned = [], []
    for t in tasks:
        if not t.in_current_schedule:
            continue
        td = data[t.task_code]
        s = engine.task_state(td, as_of, rules)
        counts[s.status] += 1
        actual.append((td, s.pct))
        planned.append((td, s.planned_pct))
    return {"as_of": as_of.isoformat(), "task_count": sum(counts.values()), "task_status_counts": counts,
            "percent_complete": _weighted(actual), "planned_percent": _weighted(planned)}


def dashboard(db: Session, c: Construction, as_of: date, today: date) -> dict:
    tasks, data, _ = load_tasks(db, c)
    rules = rules_for(c)
    active = [t for t in tasks if t.in_current_schedule]
    states = {t.task_code: engine.task_state(data[t.task_code], as_of, rules) for t in tasks}

    task_counts = {s: 0 for s in STATUSES if s != engine.NO_LINK}
    for t in active:
        task_counts[states[t.task_code].status] += 1

    # cost / earned value
    planned_total = sum(float(t.planned_cost or 0) for t in active)
    pv = sum(float(t.planned_cost or 0) * states[t.task_code].planned_pct / 100 for t in active)
    ev = sum(float(t.planned_cost or 0) * states[t.task_code].pct / 100 for t in active)
    ac = sum(states[t.task_code].actual_cost or 0 for t in active)

    # elements by level and status
    elements = load_elements(db, c)
    by_level: dict[str, dict[str, int]] = defaultdict(lambda: {s: 0 for s in STATUSES})
    el_counts = {s: 0 for s in STATUSES}
    for e in elements.values():
        if not e.has_geometry:
            continue
        pairs = [(data[x], states[x]) for x in e.codes if x in data]
        st, _ = engine.combine(pairs)
        by_level[e.level or "(no level)"][st] += 1
        el_counts[st] += 1

    # S-curve: weekly planned vs actual %
    start, end = date_range(tasks, data, today)
    points, d = [], start
    while d <= end:
        p = _weighted([(data[t.task_code], engine.planned_percent(data[t.task_code], d)) for t in active])
        a = None
        if d <= today:
            a = _weighted([(data[t.task_code], engine.task_state(data[t.task_code], d, rules).pct) for t in active])
        points.append({"date": d.isoformat(), "planned": p, "actual": a})
        d += timedelta(days=7)

    attention, upcoming = [], []
    for t in active:
        s = states[t.task_code]
        item = {**task_dict(t), "state": state_dict(t, data[t.task_code], s)}
        if s.status in (engine.DELAYED, engine.STALLED, engine.LATE_START):
            attention.append(item)
        elif s.status == engine.NOT_STARTED and s.days_to_start is not None and s.days_to_start <= 14:
            upcoming.append(item)
    severity = engine.SEVERITY
    attention.sort(key=lambda i: (-severity[i["state"]["status"]], i["planned_end"]))
    upcoming.sort(key=lambda i: i["planned_start"])

    actual_pct = _weighted([(data[t.task_code], states[t.task_code].pct) for t in active])
    planned_pct = _weighted([(data[t.task_code], states[t.task_code].planned_pct) for t in active])
    return {
        "as_of": as_of.isoformat(),
        "statuses": STATUS_META,
        "kpis": {
            "percent_complete": actual_pct,
            "planned_percent": planned_pct,
            "schedule_variance_pct": round(actual_pct - planned_pct, 1),
            "tasks_total": len(active),
            "tasks_completed": task_counts[engine.COMPLETED],
            "tasks_delayed": task_counts[engine.DELAYED],
            "tasks_stalled": task_counts[engine.STALLED],
            "tasks_late_start": task_counts[engine.LATE_START],
            "planned_cost_total": round(planned_total, 2),
            "planned_value": round(pv, 2),
            "earned_value": round(ev, 2),
            "actual_cost": round(ac, 2),
            "spi": round(ev / pv, 2) if pv else None,
            "cpi": round(ev / ac, 2) if ac else None,
            "elements_total": sum(el_counts.values()),
        },
        "task_status_counts": task_counts,
        "element_status_counts": el_counts,
        "by_level": [{"level": lv, **by_level[lv]} for lv in _ordered_levels(db, c, by_level)],
        "s_curve": points,
        "attention": attention,
        "upcoming": upcoming,
    }
