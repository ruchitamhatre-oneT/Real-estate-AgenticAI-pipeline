"""Primavera P6 XER export. Tables: PROJECT (data date), PROJWBS (WBS names), TASK (activities)."""
from app.core.time import today as site_today
from app.modules.imports.rows import ParseResult, ProgressRow, ScheduleRow, parse_code, parse_date, text


def _decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1", errors="replace")


def _tables(content: str) -> dict[str, list[dict]]:
    tables: dict[str, list[dict]] = {}
    current, fields = None, []
    for line in content.splitlines():
        parts = line.rstrip("\r\n").split("\t")
        tag = parts[0]
        if tag == "%T":
            current = parts[1].strip() if len(parts) > 1 else None
            tables.setdefault(current or "", [])
        elif tag == "%F":
            fields = [p.strip() for p in parts[1:]]
        elif tag == "%R" and current:
            values = parts[1:]
            tables[current].append({f: (values[i] if i < len(values) else "") for i, f in enumerate(fields)})
    return tables


def parse(data: bytes) -> ParseResult:
    res = ParseResult()
    content = _decode(data)
    if not content.startswith("ERMHDR"):
        res.error(None, None, "Not a Primavera XER file (missing ERMHDR header)")
        return res
    tables = _tables(content)
    tasks = tables.get("TASK", [])
    if not tasks:
        res.error(None, None, "No TASK table found in the XER file")
        return res

    for p in tables.get("PROJECT", []):
        if p.get("last_recalc_date"):
            res.status_date = parse_date(res, None, p["last_recalc_date"], "last_recalc_date", False)
            break

    wbs = {w.get("wbs_id"): w for w in tables.get("PROJWBS", [])}

    def wbs_path(wbs_id: str) -> str:
        names, seen = [], set()
        while wbs_id and wbs_id in wbs and wbs_id not in seen:
            seen.add(wbs_id)
            w = wbs[wbs_id]
            if w.get("proj_node_flag") == "Y":
                break
            names.append(w.get("wbs_short_name") or w.get("wbs_name") or "")
            wbs_id = w.get("parent_wbs_id", "")
        return ".".join(reversed([n for n in names if n]))

    for idx, t in enumerate(tasks, start=1):
        if t.get("task_type") in ("TT_WBS", "TT_LOE"):
            continue
        before = len(res.errors)
        code = parse_code(res, idx, t.get("task_code"))
        name = text(t.get("task_name"), 200) or (code or "")
        start = parse_date(res, idx, t.get("target_start_date") or t.get("early_start_date"), "target_start_date", True)
        end = parse_date(res, idx, t.get("target_end_date") or t.get("early_end_date"), "target_end_date", True)
        if len(res.errors) != before or not (code and start and end):
            continue
        res.schedule.append(ScheduleRow(idx, code, name, text(wbs_path(t.get("wbs_id", "")), 100), start, end,
                                        None, ""))
        a_start = parse_date(res, idx, t.get("act_start_date"), "act_start_date", False)
        a_end = parse_date(res, idx, t.get("act_end_date"), "act_end_date", False)
        try:
            pct = float(t.get("phys_complete_pct") or 0)
        except ValueError:
            pct = 0.0
        if t.get("status_code") == "TK_Complete":
            pct = 100.0
        if pct > 0 or a_start:
            report = res.status_date or a_end or site_today()
            res.progress.append(ProgressRow(idx, code, report, min(100.0, pct), a_start, a_end, None,
                                            "Imported from Primavera P6", ""))
    return res
