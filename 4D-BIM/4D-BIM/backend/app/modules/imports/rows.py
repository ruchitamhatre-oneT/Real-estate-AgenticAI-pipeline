"""Normalized row types produced by every parser, plus shared field validators."""
import csv
import io
from dataclasses import asdict, dataclass, field
from datetime import date, datetime

from app.utils.codes import TASK_CODE_RE, normalize_code


@dataclass
class ScheduleRow:
    row: int
    task_code: str
    task_name: str
    wbs: str
    planned_start: date
    planned_end: date
    planned_cost: float | None
    contractor: str


@dataclass
class ProgressRow:
    row: int
    task_code: str
    report_date: date
    percent_complete: float
    actual_start: date | None
    actual_end: date | None
    actual_cost: float | None
    remarks: str
    reported_by: str


@dataclass
class ParseResult:
    schedule: list[ScheduleRow] = field(default_factory=list)
    progress: list[ProgressRow] = field(default_factory=list)
    errors: list[dict] = field(default_factory=list)
    warnings: list[dict] = field(default_factory=list)
    status_date: date | None = None

    def error(self, row: int | None, column: str | None, message: str) -> None:
        self.errors.append({"row": row, "column": column, "message": message})

    def warn(self, row: int | None, column: str | None, message: str) -> None:
        self.warnings.append({"row": row, "column": column, "message": message})


def row_to_json(r) -> dict:
    d = asdict(r)
    for k, v in d.items():
        if isinstance(v, date):
            d[k] = v.isoformat()
    return d


def schedule_from_json(d: dict) -> ScheduleRow:
    return ScheduleRow(**{**d, "planned_start": date.fromisoformat(d["planned_start"]),
                          "planned_end": date.fromisoformat(d["planned_end"])})


def progress_from_json(d: dict) -> ProgressRow:
    def _d(v):
        return date.fromisoformat(v) if v else None
    return ProgressRow(**{**d, "report_date": date.fromisoformat(d["report_date"]),
                          "actual_start": _d(d.get("actual_start")), "actual_end": _d(d.get("actual_end"))})


# ---------- field helpers (collect errors instead of raising) ----------
def parse_code(res: ParseResult, row: int, value: str | None, column: str = "task_code") -> str | None:
    code = normalize_code(value)
    if not code:
        res.error(row, column, "Required")
        return None
    if not TASK_CODE_RE.match(code):
        res.error(row, column, "Use 1-50 letters, digits, '.', '-' or '_'")
        return None
    return code


def parse_date(res: ParseResult, row: int, value: str | None, column: str, required: bool) -> date | None:
    v = (value or "").strip()
    if not v:
        if required:
            res.error(row, column, "Required (YYYY-MM-DD)")
        return None
    for fmt in ("%Y-%m-%d", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            continue
    res.error(row, column, f"Invalid date '{v[:30]}', use YYYY-MM-DD")
    return None


def parse_number(res: ParseResult, row: int, value: str | None, column: str, *, required: bool = False,
                 minimum: float | None = 0, maximum: float | None = None) -> float | None:
    v = (value or "").strip().replace(",", "")
    if not v:
        if required:
            res.error(row, column, "Required")
        return None
    try:
        n = float(v)
    except ValueError:
        res.error(row, column, f"Not a number: '{v[:30]}'")
        return None
    if n != n or n in (float("inf"), float("-inf")):
        res.error(row, column, "Not a number")
        return None
    if minimum is not None and n < minimum:
        res.error(row, column, f"Must be ≥ {minimum:g}")
        return None
    if maximum is not None and n > maximum:
        res.error(row, column, f"Must be ≤ {maximum:g}")
        return None
    return n


def text(value: str | None, max_len: int) -> str:
    return (value or "").strip()[:max_len]


def read_csv(res: ParseResult, data: bytes, required: list[str], optional: list[str]):
    """Yields (line_number, row_dict). Header problems are file-level errors."""
    try:
        content = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        res.error(None, None, "File must be UTF-8 encoded CSV")
        return
    reader = csv.DictReader(io.StringIO(content, newline=""))
    header = [h.strip().lower() for h in (reader.fieldnames or [])]
    if not header:
        res.error(None, None, "The file is empty or has no header row")
        return
    reader.fieldnames = header
    missing = [c for c in required if c not in header]
    unknown = [c for c in header if c and c not in required + optional]
    dupes = sorted({c for c in header if header.count(c) > 1})
    if missing:
        res.error(1, None, "Missing column(s): " + ", ".join(missing))
    if unknown:
        res.error(1, None, "Unknown column(s): " + ", ".join(unknown) + ". Allowed: " + ", ".join(required + optional))
    if dupes:
        res.error(1, None, "Duplicate column(s): " + ", ".join(dupes))
    if missing or unknown or dupes:
        return
    for i, raw in enumerate(reader, start=2):
        if None in raw:  # more values than headers
            res.error(i, None, "Row has more values than the header")
            continue
        if not any((v or "").strip() for v in raw.values()):
            continue  # blank line
        yield i, raw
