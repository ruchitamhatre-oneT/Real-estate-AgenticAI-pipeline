"""Schedule CSV: task_code, task_name, planned_start, planned_end [, wbs, planned_cost, contractor]."""
from app.modules.imports.rows import (ParseResult, ScheduleRow, parse_code, parse_date, parse_number, read_csv,
                                      text)

REQUIRED = ["task_code", "task_name", "planned_start", "planned_end"]
OPTIONAL = ["wbs", "planned_cost", "contractor"]


def parse(data: bytes) -> ParseResult:
    res = ParseResult()
    for line, raw in read_csv(res, data, REQUIRED, OPTIONAL):
        before = len(res.errors)
        code = parse_code(res, line, raw.get("task_code"))
        name = text(raw.get("task_name"), 200)
        if not name:
            res.error(line, "task_name", "Required")
        start = parse_date(res, line, raw.get("planned_start"), "planned_start", True)
        end = parse_date(res, line, raw.get("planned_end"), "planned_end", True)
        cost = parse_number(res, line, raw.get("planned_cost"), "planned_cost")
        if len(res.errors) == before and code and start and end:
            res.schedule.append(ScheduleRow(line, code, name, text(raw.get("wbs"), 100), start, end, cost,
                                            text(raw.get("contractor"), 200)))
    return res
