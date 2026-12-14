"""Progress CSV: task_code, report_date, percent_complete [, actual_start, actual_end, actual_cost, remarks,
reported_by]."""
from datetime import date

from app.modules.imports.rows import (ParseResult, ProgressRow, parse_code, parse_date, parse_number, read_csv,
                                      text)

REQUIRED = ["task_code", "report_date", "percent_complete"]
OPTIONAL = ["actual_start", "actual_end", "actual_cost", "remarks", "reported_by"]


def parse(data: bytes, today: date) -> ParseResult:
    res = ParseResult()
    seen: dict[tuple, int] = {}
    for line, raw in read_csv(res, data, REQUIRED, OPTIONAL):
        before = len(res.errors)
        code = parse_code(res, line, raw.get("task_code"))
        rdate = parse_date(res, line, raw.get("report_date"), "report_date", True)
        pct = parse_number(res, line, raw.get("percent_complete"), "percent_complete", required=True,
                           minimum=0, maximum=100)
        a_start = parse_date(res, line, raw.get("actual_start"), "actual_start", False)
        a_end = parse_date(res, line, raw.get("actual_end"), "actual_end", False)
        cost = parse_number(res, line, raw.get("actual_cost"), "actual_cost")
        if rdate and rdate > today:
            res.error(line, "report_date", f"Report date {rdate} is in the future")
        if a_start and a_end and a_end < a_start:
            res.error(line, "actual_end", "actual_end is before actual_start")
        if a_end and rdate and a_end > rdate:
            res.error(line, "actual_end", "actual_end is after report_date")
        if code and rdate:
            key = (code, rdate)
            if key in seen:
                res.error(line, "report_date", f"Duplicate report for {code} on {rdate} (row {seen[key]})")
            else:
                seen[key] = line
        if len(res.errors) == before and code and rdate and pct is not None:
            res.progress.append(ProgressRow(line, code, rdate, pct, a_start, a_end, cost,
                                            text(raw.get("remarks"), 1000), text(raw.get("reported_by"), 200)))
    if not res.progress and not res.errors:
        res.error(None, None, "The file contains no progress rows")
    return res
