"""Schedule and progress imports: validate + preview, then confirm (one transaction, all or nothing).

Schedule (full list each time, keyed by task_code):
  existing code → update (baseline dates kept) | new code → create | missing from file → in_current_schedule=false
Progress (history, keyed by task_code + report_date):
  new → insert | same values → unchanged | different values → update (old values go to the audit log)
"""
from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import Conflict, ImportHasErrors, NotFound, ValidationFailed
from app.core.logging import get_logger
from app.core.time import today, utcnow
from app.integrations.storage import get_storage
from app.modules.audit import service as audit
from app.modules.auth.models import User
from app.modules.constructions import service as constructions
from app.modules.constructions.models import Construction
from app.modules.imports.models import IMPORT_CONFIRMED, IMPORT_DISCARDED, IMPORT_PREVIEW, Import
from app.modules.imports.rows import (ParseResult, ProgressRow, ScheduleRow, progress_from_json, row_to_json,
                                      schedule_from_json)
from app.modules.progress import parser as progress_parser
from app.modules.progress.models import ProgressReport
from app.modules.schedule.models import Task
from app.modules.schedule.parsers import detect_format, parse_schedule
from app.modules.uploads.models import Upload

log = get_logger(__name__)

_MAX_LISTED = 500  # max errors / changes kept for the preview


def _f(v) -> float | None:
    return float(v) if v is not None else None


# ---------------------------------------------------------------- preview
def create_import(db: Session, c: Construction, up: Upload, kind: str, actor: User | None) -> Import:
    if up.construction_id != c.id:
        raise NotFound("Upload not found")
    if up.kind != kind:
        raise ValidationFailed(f"This upload is a {up.kind} file, not {kind}")
    if up.status != "uploaded":
        raise ValidationFailed("Upload is not complete")

    data = get_storage().read_bytes(up.storage_key)
    if kind == "schedule":
        fmt = detect_format(up.original_name)
        res = parse_schedule(fmt, data, msp_task_code_field=c.msp_task_code_field)
    else:
        fmt = "csv"
        res = progress_parser.parse(data, today())

    tasks = {t.task_code: t for t in db.scalars(select(Task).where(Task.construction_id == c.id)).all()}
    changes: list[dict] = []
    counts: dict = {"rows": len(res.schedule) + len(res.progress)}

    if kind == "schedule":
        _preview_schedule(res, tasks, changes, counts)
        file_codes = {r.task_code for r in res.schedule}
        if res.progress:
            _preview_progress(db, res, tasks, changes, counts, extra_codes=file_codes)
    else:
        _preview_progress(db, res, tasks, changes, counts, extra_codes=set())

    previous = db.scalars(
        select(Import).join(Upload, Upload.id == Import.upload_id)
        .where(Import.construction_id == c.id, Import.kind == kind, Import.status == IMPORT_CONFIRMED,
               Upload.sha256 == up.sha256)
    ).first()
    if previous:
        res.warn(None, None, "This file is identical to an import that was already applied")

    counts["errors"], counts["warnings"] = len(res.errors), len(res.warnings)
    imp = Import(
        construction_id=c.id, kind=kind, upload_id=up.id, format=fmt, status=IMPORT_PREVIEW,
        counts=counts, errors=res.errors[:_MAX_LISTED], warnings=res.warnings[:_MAX_LISTED],
        changes=changes[:_MAX_LISTED],
        payload={"schedule": [row_to_json(r) for r in res.schedule],
                 "progress": [row_to_json(r) for r in res.progress]},
        created_by=actor.id if actor else None,
    )
    db.add(imp)
    db.flush()
    audit.record(db, actor=actor, action=f"import.{kind}.preview", entity="import", entity_id=imp.id,
                 construction_id=c.id, after={k: v for k, v in counts.items()})
    db.commit()
    log.info("import_preview", import_id=str(imp.id), kind=kind, **{k: v for k, v in counts.items()})
    return imp


def _preview_schedule(res: ParseResult, tasks: dict[str, Task], changes: list, counts: dict) -> None:
    create = update = unchanged = 0
    for r in res.schedule:
        t = tasks.get(r.task_code)
        if not t:
            create += 1
            changes.append({"action": "create", "task_code": r.task_code, "task_name": r.task_name,
                            "fields": {"planned_start": r.planned_start.isoformat(),
                                       "planned_end": r.planned_end.isoformat()}})
            continue
        diff = {}
        new = {"task_name": r.task_name, "wbs": r.wbs, "planned_start": r.planned_start, "planned_end": r.planned_end,
               "planned_cost": r.planned_cost, "contractor": r.contractor}
        old = {"task_name": t.task_name, "wbs": t.wbs, "planned_start": t.planned_start, "planned_end": t.planned_end,
               "planned_cost": _f(t.planned_cost), "contractor": t.contractor}
        for k, v in new.items():
            if v != old[k]:
                diff[k] = {"from": str(old[k]) if old[k] is not None else None,
                           "to": str(v) if v is not None else None}
        if not t.in_current_schedule:
            diff["in_current_schedule"] = {"from": "false", "to": "true"}
        if diff:
            update += 1
            changes.append({"action": "update", "task_code": r.task_code, "task_name": r.task_name, "fields": diff})
        else:
            unchanged += 1
    file_codes = {r.task_code for r in res.schedule}
    deactivate = [t for code, t in tasks.items() if code not in file_codes and t.in_current_schedule]
    for t in deactivate:
        changes.append({"action": "deactivate", "task_code": t.task_code, "task_name": t.task_name,
                        "fields": {"in_current_schedule": {"from": "true", "to": "false"}}})
    if deactivate:
        res.warn(None, None, f"{len(deactivate)} task(s) are not in this file. They will be kept but marked as "
                             "'not in current schedule'.")
    counts.update(tasks_create=create, tasks_update=update, tasks_unchanged=unchanged,
                  tasks_deactivate=len(deactivate))


def _preview_progress(db: Session, res: ParseResult, tasks: dict[str, Task], changes: list, counts: dict,
                      extra_codes: set[str]) -> None:
    valid_rows: list[ProgressRow] = []
    for r in res.progress:
        if r.task_code not in tasks and r.task_code not in extra_codes:
            res.error(r.row, "task_code", f"Task {r.task_code} is not in this construction's schedule")
        else:
            valid_rows.append(r)

    task_ids = [tasks[r.task_code].id for r in valid_rows if r.task_code in tasks]
    existing: dict[tuple[str, date], ProgressReport] = {}
    history: dict[str, list[tuple[date, float, date | None]]] = defaultdict(list)
    if task_ids:
        code_by_id = {t.id: code for code, t in tasks.items()}
        for p in db.scalars(select(ProgressReport).where(ProgressReport.task_id.in_(set(task_ids)))).all():
            code = code_by_id[p.task_id]
            existing[(code, p.report_date)] = p
            history[code].append((p.report_date, p.percent_complete, p.actual_start))

    insert = update = unchanged = 0
    for r in valid_rows:
        history[r.task_code] = [h for h in history[r.task_code] if h[0] != r.report_date]
        history[r.task_code].append((r.report_date, r.percent_complete, r.actual_start))
        old = existing.get((r.task_code, r.report_date))
        if not old:
            insert += 1
            changes.append({"action": "insert", "task_code": r.task_code, "report_date": r.report_date.isoformat(),
                            "percent_complete": r.percent_complete})
            continue
        old_vals = (old.percent_complete, old.actual_start, old.actual_end, _f(old.actual_cost), old.remarks,
                    old.reported_by)
        new_vals = (r.percent_complete, r.actual_start, r.actual_end, r.actual_cost, r.remarks, r.reported_by)
        if old_vals == new_vals:
            unchanged += 1
        else:
            update += 1
            changes.append({"action": "update", "task_code": r.task_code, "report_date": r.report_date.isoformat(),
                            "percent_complete": r.percent_complete,
                            "fields": {"percent_complete": {"from": old.percent_complete, "to": r.percent_complete}}})

    # warnings + automatic fills
    for code, items in history.items():
        items.sort(key=lambda h: h[0])
        prev = None
        for d, pct, _ in items:
            if prev is not None and pct < prev:
                res.warn(None, "percent_complete", f"{code}: progress goes down from {prev:g}% to {pct:g}% on {d}")
            prev = pct
    first_start: dict[str, date] = {}
    for code, items in history.items():
        starts = [h[2] for h in items if h[2]]
        positives = [h[0] for h in items if h[1] > 0]
        if starts:
            first_start[code] = min(starts)
        elif positives:
            first_start[code] = min(positives)
    filled_start, filled_end = set(), set()
    for r in valid_rows:
        if r.percent_complete > 0 and not r.actual_start and r.task_code in first_start:
            r.actual_start = first_start[r.task_code]
            filled_start.add(r.task_code)
        if r.percent_complete >= 100 and not r.actual_end:
            r.actual_end = r.report_date
            filled_end.add(r.task_code)
    for code in sorted(filled_start):
        res.warn(None, "actual_start", f"{code}: actual_start was empty, set to {first_start[code]}")
    for code in sorted(filled_end):
        res.warn(None, "actual_end", f"{code}: 100% without actual_end, set to the report date")

    res.progress = valid_rows
    counts.update(progress_insert=insert, progress_update=update, progress_unchanged=unchanged)


# ---------------------------------------------------------------- confirm
def confirm(db: Session, imp: Import, actor: User | None) -> Import:
    if imp.status != IMPORT_PREVIEW:
        raise Conflict(f"Import is already {imp.status}")
    if imp.errors:
        raise ImportHasErrors(details={"errors": len(imp.errors)})
    c = db.scalars(select(Construction).where(Construction.id == imp.construction_id).with_for_update()).one()

    schedule_rows = [schedule_from_json(d) for d in imp.payload.get("schedule", [])]
    progress_rows = [progress_from_json(d) for d in imp.payload.get("progress", [])]
    result: dict = {}
    if schedule_rows:
        result.update(apply_schedule(db, c, schedule_rows, imp.id))
    if progress_rows:
        result.update(apply_progress(db, c, progress_rows, imp.id, actor))

    imp.status = IMPORT_CONFIRMED
    imp.confirmed_by = actor.id if actor else None
    imp.confirmed_at = utcnow()
    imp.counts = {**imp.counts, "applied": result}
    imp.payload = {}  # rows are now in the tables; keep the import record small
    constructions.refresh_status(db, c)
    audit.record(db, actor=actor, action=f"import.{imp.kind}.confirm", entity="import", entity_id=imp.id,
                 construction_id=c.id, after=result)
    db.commit()
    log.info("import_confirmed", import_id=str(imp.id), kind=imp.kind, **result)
    return imp


def apply_schedule(db: Session, c: Construction, rows: list[ScheduleRow], import_id: int) -> dict:
    tasks = {t.task_code: t for t in db.scalars(select(Task).where(Task.construction_id == c.id)).all()}
    created = updated = 0
    for order, r in enumerate(rows):
        t = tasks.get(r.task_code)
        if t is None:
            t = Task(construction_id=c.id, task_code=r.task_code, baseline_start=r.planned_start,
                     baseline_end=r.planned_end, created_import_id=import_id)
            db.add(t)
            tasks[r.task_code] = t
            created += 1
        else:
            before = (t.task_name, t.wbs, t.contractor, t.planned_start, t.planned_end, _f(t.planned_cost),
                      t.in_current_schedule)
            after = (r.task_name, r.wbs, r.contractor, r.planned_start, r.planned_end, r.planned_cost, True)
            if before != after:
                updated += 1
        t.task_name, t.wbs, t.contractor = r.task_name, r.wbs, r.contractor
        t.planned_start, t.planned_end, t.planned_cost = r.planned_start, r.planned_end, r.planned_cost
        t.sort_order, t.in_current_schedule, t.updated_import_id = order, True, import_id
    codes = {r.task_code for r in rows}
    deactivated = 0
    for code, t in tasks.items():
        if code not in codes and t.in_current_schedule:
            t.in_current_schedule = False
            deactivated += 1
    db.flush()
    return {"tasks_created": created, "tasks_updated": updated, "tasks_deactivated": deactivated}


def apply_progress(db: Session, c: Construction, rows: list[ProgressRow], import_id: int,
                   actor: User | None) -> dict:
    tasks = {t.task_code: t for t in db.scalars(select(Task).where(Task.construction_id == c.id)).all()}
    missing = sorted({r.task_code for r in rows if r.task_code not in tasks})
    if missing:
        raise ImportHasErrors("Tasks no longer exist: " + ", ".join(missing[:20]))
    task_ids = {tasks[r.task_code].id for r in rows}
    existing = {(p.task_id, p.report_date): p for p in
                db.scalars(select(ProgressReport).where(ProgressReport.task_id.in_(task_ids))).all()}
    inserted = updated = 0
    corrections = []
    for r in rows:
        t = tasks[r.task_code]
        p = existing.get((t.id, r.report_date))
        if p is None:
            p = ProgressReport(construction_id=c.id, task_id=t.id, report_date=r.report_date)
            db.add(p)
            existing[(t.id, r.report_date)] = p
            inserted += 1
        else:
            old = (p.percent_complete, p.actual_start, p.actual_end, _f(p.actual_cost), p.remarks, p.reported_by)
            if old == (r.percent_complete, r.actual_start, r.actual_end, r.actual_cost, r.remarks, r.reported_by):
                continue
            corrections.append({"task_code": r.task_code, "report_date": r.report_date.isoformat(),
                                "percent_from": p.percent_complete, "percent_to": r.percent_complete})
            updated += 1
        p.percent_complete, p.actual_start, p.actual_end = r.percent_complete, r.actual_start, r.actual_end
        p.actual_cost, p.remarks, p.reported_by, p.import_id = r.actual_cost, r.remarks, r.reported_by, import_id
    if corrections:
        audit.record(db, actor=actor, action="progress.correct", entity="import", entity_id=import_id,
                     construction_id=c.id, after={"corrections": corrections[:200]})
    db.flush()
    return {"progress_inserted": inserted, "progress_updated": updated}


# ---------------------------------------------------------------- misc
def get(db: Session, import_id: int) -> Import:
    imp = db.get(Import, import_id)
    if not imp:
        raise NotFound("Import not found")
    return imp


def discard(db: Session, imp: Import, actor: User) -> Import:
    if imp.status != IMPORT_PREVIEW:
        raise Conflict(f"Import is already {imp.status}")
    imp.status = IMPORT_DISCARDED
    imp.payload = {}
    audit.record(db, actor=actor, action=f"import.{imp.kind}.discard", entity="import", entity_id=imp.id,
                 construction_id=imp.construction_id)
    db.commit()
    return imp


def list_imports(db: Session, c: Construction) -> list[tuple[Import, str]]:
    rows = db.execute(select(Import, Upload.original_name).join(Upload, Upload.id == Import.upload_id)
                      .where(Import.construction_id == c.id).order_by(Import.created_at.desc()).limit(200)).all()
    return [(i, n) for i, n in rows]
