"""Schedule parsers. Every format is converted to ScheduleRow (+ ProgressRow when the file has % complete)."""
from app.modules.imports.rows import ParseResult


def detect_format(filename: str) -> str:
    name = filename.lower()
    if name.endswith(".csv"):
        return "csv"
    if name.endswith(".xml"):
        return "msp_xml"
    if name.endswith(".xer"):
        return "p6_xer"
    raise ValueError("Unsupported schedule format")


def parse_schedule(fmt: str, data: bytes, *, msp_task_code_field: str = "Text1") -> ParseResult:
    if fmt == "csv":
        from app.modules.schedule.parsers.csv_parser import parse

        res = parse(data)
    elif fmt == "msp_xml":
        from app.modules.schedule.parsers.msp_xml_parser import parse

        res = parse(data, task_code_field=msp_task_code_field)
    elif fmt == "p6_xer":
        from app.modules.schedule.parsers.p6_xer_parser import parse

        res = parse(data)
    else:
        raise ValueError(fmt)
    validate_schedule_rows(res)
    return res


def validate_schedule_rows(res: ParseResult) -> None:
    seen: dict[str, int] = {}
    for r in res.schedule:
        if r.task_code in seen:
            res.error(r.row, "task_code", f"Duplicate task code {r.task_code} (also on row {seen[r.task_code]})")
        else:
            seen[r.task_code] = r.row
        if r.planned_end < r.planned_start:
            res.error(r.row, "planned_end", "planned_end is before planned_start")
    if not res.schedule and not res.errors:
        res.error(None, None, "The file contains no tasks")
