"""Microsoft Project XML (File → Save As → XML).

task_code: the custom text field named by `task_code_field` (default Text1, or a field whose alias is
'TaskCode'); falls back to the task's WBS. Summary tasks are skipped.
"""
from lxml import etree

from app.core.time import today as site_today
from app.modules.imports.rows import ParseResult, ProgressRow, ScheduleRow, parse_code, parse_date, text

NS = "{http://schemas.microsoft.com/project}"


def _t(el, tag: str) -> str:
    child = el.find(NS + tag)
    if child is None:
        child = el.find(tag)
    return (child.text or "").strip() if child is not None and child.text else ""


def parse(data: bytes, task_code_field: str = "Text1") -> ParseResult:
    res = ParseResult()
    parser = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=False, load_dtd=False)
    try:
        root = etree.fromstring(data, parser=parser)
    except etree.XMLSyntaxError as exc:
        res.error(None, None, f"Invalid XML: {exc}")
        return res

    # Resolve which ExtendedAttribute FieldID holds the task code
    field_ids = set()
    for ea in root.iter(NS + "ExtendedAttribute"):
        if ea.getparent() is not None and ea.getparent().tag.endswith("ExtendedAttributes"):
            name, alias, fid = _t(ea, "FieldName"), _t(ea, "Alias"), _t(ea, "FieldID")
            if fid and (name.lower() == task_code_field.lower() or alias.lower() in ("taskcode", "task_code")):
                field_ids.add(fid)

    sd = _t(root, "StatusDate")
    if sd:
        res.status_date = parse_date(res, None, sd, "StatusDate", False)

    tasks = root.find(NS + "Tasks")
    if tasks is None:
        res.error(None, None, "No <Tasks> element found; is this an MS Project XML file?")
        return res

    for idx, t in enumerate(tasks.findall(NS + "Task"), start=1):
        if _t(t, "UID") == "0" or _t(t, "Summary") == "1" or _t(t, "IsNull") == "1":
            continue
        code_value = ""
        for ea in t.findall(NS + "ExtendedAttribute"):
            if _t(ea, "FieldID") in field_ids:
                code_value = _t(ea, "Value")
        if not code_value:
            code_value = _t(t, "WBS")
        row = idx
        before = len(res.errors)
        code = parse_code(res, row, code_value)
        name = text(_t(t, "Name"), 200) or (code or "")
        start = parse_date(res, row, _t(t, "Start"), "Start", True)
        end = parse_date(res, row, _t(t, "Finish"), "Finish", True)
        cost_raw = _t(t, "Cost")
        try:
            cost = float(cost_raw) / 100 if cost_raw else None  # MSP stores cost in cents
        except ValueError:
            cost = None
        if len(res.errors) != before or not (code and start and end):
            continue
        res.schedule.append(ScheduleRow(row, code, name, text(_t(t, "WBS"), 100), start, end, cost, ""))

        pct_raw = _t(t, "PercentComplete")
        a_start = parse_date(res, row, _t(t, "ActualStart"), "ActualStart", False)
        a_end = parse_date(res, row, _t(t, "ActualFinish"), "ActualFinish", False)
        try:
            pct = float(pct_raw) if pct_raw else 0.0
        except ValueError:
            pct = 0.0
        if pct > 0 or a_start:
            report = res.status_date or a_end or site_today()
            res.progress.append(ProgressRow(row, code, report, min(100.0, pct), a_start, a_end, None,
                                            "Imported from MS Project", ""))
    return res
