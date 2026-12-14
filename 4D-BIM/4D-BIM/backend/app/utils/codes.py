"""Task code normalization and typo suggestions."""
import re

TASK_CODE_RE = re.compile(r"^[A-Za-z0-9._-]{1,50}$")
CONSTRUCTION_CODE_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,49}$")


def normalize_code(code: str | None) -> str:
    return (code or "").strip().upper()


def split_codes(value: str | None) -> list[str]:
    """'T-1; t-2 ;' -> ['T-1', 'T-2'] (deduplicated, order kept)."""
    out: list[str] = []
    for part in (value or "").replace(",", ";").split(";"):
        c = normalize_code(part)
        if c and c not in out:
            out.append(c)
    return out


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def closest(code: str, candidates: list[str], max_distance: int = 2) -> str | None:
    best, best_d = None, max_distance + 1
    for c in candidates:
        d = levenshtein(code, c)
        if d < best_d:
            best, best_d = c, d
    return best if best_d <= max_distance else None
