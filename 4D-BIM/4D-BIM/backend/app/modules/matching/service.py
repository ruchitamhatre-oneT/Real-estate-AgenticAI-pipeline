"""Element ↔ task linking by task code (no mapping table) and the match report."""
from collections import defaultdict
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.bim.models import Element, ElementTaskCode, ManualTaskLink
from app.modules.constructions.models import Construction
from app.modules.schedule.models import Task
from app.utils.codes import closest


@dataclass
class ElementInfo:
    id: int
    global_id: str
    ifc_class: str
    name: str
    type_name: str
    level: str
    tag: str
    has_geometry: bool
    ifc_codes: list[str] = field(default_factory=list)
    codes: list[str] = field(default_factory=list)
    source: str = "ifc"  # ifc | manual


def load_elements(db: Session, c: Construction, model_version_id: int | None = None) -> dict[str, ElementInfo]:
    mv_id = model_version_id or c.active_model_version_id
    if not mv_id:
        return {}
    rows = db.execute(
        select(Element.id, Element.global_id, Element.ifc_class, Element.name, Element.type_name, Element.level,
               Element.tag, Element.has_geometry).where(Element.model_version_id == mv_id)
    ).all()
    elements = {r.global_id: ElementInfo(r.id, r.global_id, r.ifc_class, r.name, r.type_name, r.level, r.tag,
                                         r.has_geometry) for r in rows}
    by_id = {e.id: e for e in elements.values()}
    for element_id, code in db.execute(
        select(ElementTaskCode.element_id, ElementTaskCode.task_code)
        .where(ElementTaskCode.model_version_id == mv_id)
    ).all():
        e = by_id.get(element_id)
        if e and code not in e.ifc_codes:
            e.ifc_codes.append(code)
    for e in elements.values():
        e.codes = list(e.ifc_codes)

    manual: dict[str, list[str]] = defaultdict(list)
    for gid, code in db.execute(select(ManualTaskLink.global_id, ManualTaskLink.task_code)
                                .where(ManualTaskLink.construction_id == c.id)).all():
        manual[gid].append(code)
    for gid, codes in manual.items():
        if gid in elements:
            elements[gid].codes = sorted(codes)
            elements[gid].source = "manual"
    return elements


def match_report(db: Session, c: Construction) -> dict:
    elements = load_elements(db, c)
    tasks = {t.task_code: t for t in db.scalars(select(Task).where(Task.construction_id == c.id)).all()}
    task_codes = list(tasks)
    visual = [e for e in elements.values() if e.has_geometry]

    linked, unlinked, unknown = [], [], defaultdict(list)
    per_task = defaultdict(int)
    for e in visual:
        known = [x for x in e.codes if x in tasks]
        for x in e.codes:
            if x not in tasks:
                unknown[x].append(e.global_id)
        if known:
            linked.append(e)
            for x in known:
                per_task[x] += 1
        else:
            unlinked.append(e)

    def el(e: ElementInfo) -> dict:
        return {"global_id": e.global_id, "ifc_class": e.ifc_class, "name": e.name, "level": e.level,
                "codes": e.codes, "source": e.source}

    return {
        "model_version_id": str(c.active_model_version_id) if c.active_model_version_id else None,
        "summary": {
            "elements_total": len(visual),
            "elements_linked": len(linked),
            "elements_unlinked": len(unlinked),
            "elements_manual": sum(1 for e in visual if e.source == "manual"),
            "tasks_total": len(tasks),
            "tasks_with_elements": sum(1 for x in tasks if per_task.get(x)),
            "tasks_without_elements": sum(1 for x in tasks if not per_task.get(x)),
            "unknown_codes": len(unknown),
        },
        "unknown_codes": [
            {"code": code, "element_count": len(gids), "global_ids": gids[:500],
             "suggestion": closest(code, task_codes)}
            for code, gids in sorted(unknown.items())
        ],
        "unlinked_elements": [el(e) for e in sorted(unlinked, key=lambda e: (e.level, e.ifc_class, e.name))],
        "tasks_without_elements": [
            {"task_code": t.task_code, "task_name": t.task_name, "in_current_schedule": t.in_current_schedule}
            for t in sorted(tasks.values(), key=lambda t: t.sort_order) if not per_task.get(t.task_code)
        ],
        "tasks": [{"task_code": t.task_code, "task_name": t.task_name, "element_count": per_task.get(t.task_code, 0)}
                  for t in sorted(tasks.values(), key=lambda t: t.sort_order)],
    }
