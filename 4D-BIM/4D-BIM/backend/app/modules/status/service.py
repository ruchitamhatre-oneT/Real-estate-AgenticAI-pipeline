"""Loads schedule/progress/elements and applies the status engine."""
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import NotFound
from app.modules.bim.models import Element
from app.modules.constructions.models import Construction
from app.modules.matching.service import load_elements
from app.modules.progress.models import ProgressReport
from app.modules.schedule.models import Task
from app.modules.status import engine
from app.modules.status.engine import STATUS_META, Report, Rules, TaskData
from app.modules.status.texts import combined_sentence, task_sentence


def rules_for(c: Construction) -> Rules:
    return Rules(stall_days=c.stall_days, late_start_enabled=c.late_start_enabled)


def _f(v):
    return float(v) if v is not None else None


def load_tasks(db: Session, c: Construction) -> tuple[list[Task], dict[str, TaskData], dict[str, list]]:
    tasks = list(db.scalars(select(Task).where(Task.construction_id == c.id).order_by(Task.sort_order)).all())
    reports_by_task: dict[int, list[ProgressReport]] = defaultdict(list)
    for p in db.scalars(select(ProgressReport).where(ProgressReport.construction_id == c.id)
                        .order_by(ProgressReport.report_date)).all():
        reports_by_task[p.task_id].append(p)
    data: dict[str, TaskData] = {}
    raw: dict[str, list] = {}
    for t in tasks:
        reps = reports_by_task.get(t.id, [])
        raw[t.task_code] = reps
        data[t.task_code] = TaskData(
            code=t.task_code, planned_start=t.planned_start, planned_end=t.planned_end,
            planned_cost=_f(t.planned_cost),
            reports=[Report(p.report_date, p.percent_complete, p.actual_start, p.actual_end, _f(p.actual_cost),
                            p.remarks) for p in reps],
        )
    return tasks, data, raw


def date_range(tasks: list[Task], data: dict[str, TaskData], today: date) -> tuple[date, date]:
    starts = [t.planned_start for t in tasks] + [r.date for d in data.values() for r in d.reports]
    ends = [t.planned_end for t in tasks] + [r.date for d in data.values() for r in d.reports]
    if not starts:
        return today - timedelta(days=30), today + timedelta(days=30)
    return min(starts) - timedelta(days=7), max(ends + [today]) + timedelta(days=7)


def state_dict(t: Task, td: TaskData, s: engine.TaskState) -> dict:
    return {
        "status": s.status,
        "label": STATUS_META[s.status]["label"],
        "color": STATUS_META[s.status]["color"],
        "text": task_sentence(td, s),
        "percent_complete": s.pct,
        "planned_percent": s.planned_pct,
        "actual_start": s.actual_start.isoformat() if s.actual_start else None,
        "actual_end": s.actual_end.isoformat() if s.actual_end else None,
        "actual_cost": s.actual_cost,
        "last_report_date": s.last_report.date.isoformat() if s.last_report else None,
        "last_remarks": s.last_report.remarks if s.last_report else "",
        "last_change_date": s.last_change_date.isoformat() if s.last_change_date else None,
        "days_finish_variance": s.days_finish_variance,
        "days_overdue": s.days_overdue,
        "days_stalled": s.days_stalled,
        "days_to_start": s.days_to_start,
        "days_left": s.days_left,
        "days_late_start": s.days_late_start,
    }


def task_dict(t: Task) -> dict:
    return {
        "id": str(t.id),
        "task_code": t.task_code,
        "task_name": t.task_name,
        "wbs": t.wbs,
        "contractor": t.contractor,
        "planned_start": t.planned_start.isoformat(),
        "planned_end": t.planned_end.isoformat(),
        "baseline_start": t.baseline_start.isoformat(),
        "baseline_end": t.baseline_end.isoformat(),
        "planned_cost": _f(t.planned_cost),
        "in_current_schedule": t.in_current_schedule,
    }


def import_sources(db: Session, c: Construction) -> dict[int, dict]:
    """import id → {file, version, imported_at} so each progress report shows which upload it came from."""
    from app.modules.imports.models import IMPORT_CONFIRMED, Import
    from app.modules.uploads.models import Upload

    rows = db.execute(select(Import.id, Import.kind, Import.confirmed_at, Upload.original_name)
                      .join(Upload, Upload.id == Import.upload_id)
                      .where(Import.construction_id == c.id, Import.status == IMPORT_CONFIRMED)
                      .order_by(Import.confirmed_at)).all()
    out, n = {}, {"schedule": 0, "progress": 0}
    for r in rows:
        n[r.kind] += 1
        out[r.id] = {"file": r.original_name, "kind": r.kind, "version": n[r.kind],
                     "imported_at": r.confirmed_at.isoformat() if r.confirmed_at else None}
    return out


def history_list(reps: list[ProgressReport], as_of: date, sources: dict[int, dict] | None = None) -> list[dict]:
    sources = sources or {}
    return [{
        "source": sources.get(p.import_id) if p.import_id else None,
        "report_date": p.report_date.isoformat(), "percent_complete": p.percent_complete,
        "actual_start": p.actual_start.isoformat() if p.actual_start else None,
        "actual_end": p.actual_end.isoformat() if p.actual_end else None,
        "actual_cost": _f(p.actual_cost), "remarks": p.remarks, "reported_by": p.reported_by,
        "after_as_of": p.report_date > as_of,
    } for p in reversed(reps)]


# ---------------------------------------------------------------- timeline (for the slider)
def timeline(db: Session, c: Construction, today: date) -> dict:
    tasks, data, _ = load_tasks(db, c)
    rules = rules_for(c)
    start, end = date_range(tasks, data, today)
    elements = load_elements(db, c)
    levels = [lv["name"] for lv in (_active_levels(db, c) or [])]

    task_out, count = [], defaultdict(int)
    for e in elements.values():
        if e.has_geometry:
            for code in e.codes:
                if code in data:
                    count[code] += 1
    for t in tasks:
        td = data[t.task_code]
        task_out.append({**task_dict(t), "element_count": count.get(t.task_code, 0),
                         "segments": engine.task_segments(td, rules, start)})

    groups: list[dict] = []
    group_index: dict[tuple, int] = {}
    classes: list[str] = []
    class_index: dict[str, int] = {}
    level_index = {name: i for i, name in enumerate(levels)}
    el_out = []
    for e in elements.values():
        if not e.has_geometry:
            continue
        codes = tuple(x for x in e.codes if x in data)
        gi = -1
        if codes:
            if codes not in group_index:
                group_index[codes] = len(groups)
                groups.append({"task_codes": list(codes),
                               "segments": engine.group_segments([data[x] for x in codes], rules, start)})
            gi = group_index[codes]
        if e.level and e.level not in level_index:
            level_index[e.level] = len(levels)
            levels.append(e.level)
        if e.ifc_class not in class_index:
            class_index[e.ifc_class] = len(classes)
            classes.append(e.ifc_class)
        el_out.append([e.global_id, gi, level_index.get(e.level, -1), class_index[e.ifc_class], e.name])

    return {
        "today": today.isoformat(),
        "range": {"start": start.isoformat(), "end": end.isoformat()},
        "statuses": STATUS_META,
        "rules": {"stall_days": rules.stall_days, "late_start_enabled": rules.late_start_enabled},
        "tasks": task_out,
        "groups": groups,
        "levels": levels,
        "classes": classes,
        "elements": el_out,  # [global_id, group index (-1 = no link), level index, class index, name]
    }


def _active_levels(db: Session, c: Construction):
    if not c.active_model_version_id:
        return []
    from app.modules.bim.models import ModelVersion

    mv = db.get(ModelVersion, c.active_model_version_id)
    return mv.levels if mv else []


# ---------------------------------------------------------------- details
def element_detail(db: Session, c: Construction, global_id: str, as_of: date) -> dict:
    if not c.active_model_version_id:
        raise NotFound("No active model")
    el = db.scalars(select(Element).where(Element.model_version_id == c.active_model_version_id,
                                          Element.global_id == global_id)).first()
    if not el:
        raise NotFound("Element not found in the active model")
    info = load_elements(db, c).get(global_id)
    tasks, data, raw = load_tasks(db, c)
    by_code = {t.task_code: t for t in tasks}
    rules = rules_for(c)
    sources = import_sources(db, c)

    task_items, pairs = [], []
    for code in (info.codes if info else []):
        t = by_code.get(code)
        if not t:
            continue
        td = data[code]
        s = engine.task_state(td, as_of, rules)
        pairs.append((td, s))
        task_items.append({**task_dict(t), "state": state_dict(t, td, s),
                           "history": history_list(raw[code], as_of, sources)})
    status, pct = engine.combine(pairs)
    unknown = [x for x in (info.codes if info else []) if x not in by_code]
    return {
        "as_of": as_of.isoformat(),
        "element": {
            "global_id": el.global_id, "ifc_class": el.ifc_class, "name": el.name, "type_name": el.type_name,
            "level": el.level, "tag": el.tag, "parent_global_id": el.parent_global_id,
            "ifc_task_codes": el.ifc_task_codes, "properties": el.properties,
        },
        "link": {"source": info.source if info else "ifc", "task_codes": info.codes if info else [],
                 "unknown_codes": unknown},
        "status": {"status": status, "label": STATUS_META[status]["label"], "color": STATUS_META[status]["color"],
                   "percent_complete": pct, "text": combined_sentence(status, pct, len(pairs))},
        "tasks": task_items,
    }


def task_detail(db: Session, c: Construction, task_code: str, as_of: date) -> dict:
    tasks, data, raw = load_tasks(db, c)
    t = next((x for x in tasks if x.task_code == task_code.upper()), None)
    if not t:
        raise NotFound("Task not found")
    td = data[t.task_code]
    s = engine.task_state(td, as_of, rules_for(c))
    gids = [e.global_id for e in load_elements(db, c).values() if e.has_geometry and t.task_code in e.codes]
    return {"as_of": as_of.isoformat(), **task_dict(t), "state": state_dict(t, td, s),
            "history": history_list(raw[t.task_code], as_of, import_sources(db, c)), "global_ids": gids}


def tasks_at(db: Session, c: Construction, as_of: date) -> list[dict]:
    tasks, data, _ = load_tasks(db, c)
    rules = rules_for(c)
    count = defaultdict(int)
    for e in load_elements(db, c).values():
        if e.has_geometry:
            for code in e.codes:
                count[code] += 1
    out = []
    for t in tasks:
        td = data[t.task_code]
        s = engine.task_state(td, as_of, rules)
        out.append({**task_dict(t), "element_count": count.get(t.task_code, 0), "state": state_dict(t, td, s)})
    return out
