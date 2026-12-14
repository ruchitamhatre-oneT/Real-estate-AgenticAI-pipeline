"""Build Amazon QuickSight datasets (flat CSV files) from the 4D demo snapshot.

Source : demo/web/public/demo-data/  (exported from the real backend, see demo/README.md)
Output : quicksight/datasets/*.csv   (one file = one QuickSight dataset, no joins needed)

Every status, %, KPI and sentence comes from the snapshot, which the real status engine produced.
This script only flattens it into tables and adds deep links into the 4D site.

Usage:
    python quicksight/scripts/build_datasets.py
    python quicksight/scripts/build_datasets.py --site https://4d-bim.netlify.app
"""
import argparse
import bisect
import csv
import json
from datetime import date
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "demo" / "web" / "public" / "demo-data"
OUT = ROOT / "quicksight" / "datasets"

STATUS_ORDER = ["completed", "in_progress", "delayed", "stalled", "late_start", "not_started", "no_link"]


def load(name: str):
    return json.loads((SRC / name).read_text(encoding="utf-8"))


def write(name: str, header: list[str], rows: list[list]) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / name, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        for r in rows:
            w.writerow(["" if v is None else v for v in r])
    return len(rows)


def segment_at(segments: list[dict], d: str) -> dict:
    """Same lookup the website does: last segment that starts on or before d."""
    starts = [s["from"] for s in segments]
    i = bisect.bisect_right(starts, d) - 1
    return segments[i] if i >= 0 else {"status": "not_started", "pct": 0}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--site", default="https://4d-bim.netlify.app", help="public URL of the 4D demo site")
    args = p.parse_args()
    site = args.site.rstrip("/")

    if not (SRC / "timeline.json").exists():
        raise SystemExit(f"Snapshot not found in {SRC}. Run demo/scripts/export_demo_data.py first.")

    c = load("construction.json")
    tl = load("timeline.json")
    tasks = load("tasks.json")
    elements = load("elements.json")
    meta = tl["statuses"]
    snap = c["snapshot_date"]
    code, name = c["code"], c["name"]
    days = sorted(p.stem for p in (SRC / "day").glob("*.json"))
    day = {d: json.loads((SRC / "day" / f"{d}.json").read_text(encoding="utf-8")) for d in days}

    def label(s):
        return meta[s]["label"]

    def order(s):
        return STATUS_ORDER.index(s) + 1

    def task_link(task_code, d=snap):
        return f"{site}/?task={quote(task_code)}&date={d}"

    counts = {}

    # 1. tasks.csv – one row per task, status as of the snapshot date
    header = ["construction", "construction_name", "as_of", "task_code", "task_name", "wbs", "contractor",
              "planned_start", "planned_end", "baseline_start", "baseline_end", "planned_duration_days",
              "planned_cost", "in_current_schedule", "element_count", "status", "status_label", "status_order",
              "status_text", "percent_complete", "planned_percent", "schedule_gap_pct", "actual_start", "actual_end",
              "actual_cost", "earned_value", "cost_variance", "days_finish_variance", "days_overdue", "days_stalled",
              "days_late_start", "days_to_start", "days_left", "last_report_date", "last_remarks",
              "needs_attention", "viewer_url"]
    rows = []
    for t in tasks:
        s = day[snap]["tasks"][t["task_code"]]
        dur = (date.fromisoformat(t["planned_end"]) - date.fromisoformat(t["planned_start"])).days + 1
        ev = round((t["planned_cost"] or 0) * s["percent_complete"] / 100, 2) if t["planned_cost"] else None
        cv = round(ev - s["actual_cost"], 2) if ev is not None and s["actual_cost"] is not None else None
        rows.append([code, name, snap, t["task_code"], t["task_name"], t["wbs"], t["contractor"],
                     t["planned_start"], t["planned_end"], t["baseline_start"], t["baseline_end"], dur,
                     t["planned_cost"], "yes" if t["in_current_schedule"] else "no", t["element_count"],
                     s["status"], s["label"], order(s["status"]), s["text"], s["percent_complete"],
                     s["planned_percent"], round(s["percent_complete"] - s["planned_percent"], 1),
                     s["actual_start"], s["actual_end"], s["actual_cost"], ev, cv, s["days_finish_variance"],
                     s["days_overdue"], s["days_stalled"], s["days_late_start"], s["days_to_start"], s["days_left"],
                     s["last_report_date"], s["last_remarks"],
                     "yes" if s["status"] in ("delayed", "stalled", "late_start") else "no",
                     task_link(t["task_code"])])
    counts["tasks.csv"] = write("tasks.csv", header, rows)

    # 2. task_status_daily.csv – every task on every day (trends, replay, filters by date)
    header = ["construction", "date", "date_text", "task_code", "task_name", "contractor", "status", "status_label",
              "status_order", "percent_complete", "planned_percent", "schedule_gap_pct", "actual_cost",
              "days_overdue", "days_stalled", "is_past", "viewer_url"]
    rows = []
    by_code = {t["task_code"]: t for t in tasks}
    for d in days:
        for tc, s in day[d]["tasks"].items():
            t = by_code[tc]
            rows.append([code, d, d, tc, t["task_name"], t["contractor"], s["status"], s["label"], order(s["status"]),
                         s["percent_complete"], s["planned_percent"],
                         round(s["percent_complete"] - s["planned_percent"], 1), s["actual_cost"],
                         s["days_overdue"], s["days_stalled"], "yes" if d <= snap else "no", task_link(tc, d)])
    counts["task_status_daily.csv"] = write("task_status_daily.csv", header, rows)

    # 3. kpi_daily.csv – project KPIs per day (S-curve, SPI/CPI trend)
    header = ["construction", "date", "date_text", "is_past", "percent_complete", "planned_percent",
              "schedule_variance_pct", "tasks_total", "tasks_completed", "tasks_in_progress", "tasks_delayed",
              "tasks_stalled", "tasks_late_start", "tasks_not_started", "planned_cost_total", "planned_value",
              "earned_value", "actual_cost", "spi", "cpi"]
    rows = []
    for d in days:
        k, sc = day[d]["dashboard"]["kpis"], day[d]["dashboard"]["task_status_counts"]
        past = d <= snap
        # after the snapshot date only the plan is known; actual values stay empty
        n = (lambda key: sc.get(key, 0)) if past else (lambda key: None)
        rows.append([code, d, d, "yes" if past else "no",
                     k["percent_complete"] if past else None, k["planned_percent"],
                     k["schedule_variance_pct"] if past else None, k["tasks_total"], n("completed"),
                     n("in_progress"), n("delayed"), n("stalled"), n("late_start"),
                     n("not_started"), k["planned_cost_total"], k["planned_value"],
                     k["earned_value"] if past else None, k["actual_cost"] if past else None,
                     k["spi"] if past else None, k["cpi"] if past else None])
    counts["kpi_daily.csv"] = write("kpi_daily.csv", header, rows)

    # 4. level_status_daily.csv – elements per floor and status per day (3D progress by floor)
    header = ["construction", "date", "date_text", "is_past", "level", "level_order", "status", "status_label",
              "status_order", "element_count"]
    rows = []
    level_order = {lv: i + 1 for i, lv in enumerate(tl["levels"])}
    for d in days:
        for row in day[d]["dashboard"]["by_level"]:
            for s in STATUS_ORDER:
                n = row.get(s, 0)
                if n:
                    rows.append([code, d, d, "yes" if d <= snap else "no", row["level"],
                                 level_order.get(row["level"], 99), s, label(s), order(s), n])
    counts["level_status_daily.csv"] = write("level_status_daily.csv", header, rows)

    # 5. elements.csv – every 3D element with its task link and status on the snapshot date
    header = ["construction", "as_of", "global_id", "ifc_class", "element_type", "name", "type_name", "level",
              "level_order", "tag", "task_codes", "linked", "link_source", "status", "status_label", "status_order",
              "percent_complete", "viewer_url"]
    rows = []
    for gid, group, lvl, cls, ename in tl["elements"]:
        e = elements[gid]
        el, link = e["element"], e["link"]
        seg = segment_at(tl["groups"][group]["segments"], snap) if group >= 0 else {"status": "no_link", "pct": 0}
        level = tl["levels"][lvl] if lvl >= 0 else ""
        rows.append([code, snap, gid, el["ifc_class"], el["ifc_class"].removeprefix("Ifc"), el["name"],
                     el["type_name"], level, level_order.get(level, 99), el["tag"], ";".join(link["task_codes"]),
                     "yes" if group >= 0 else "no", link["source"], seg["status"], label(seg["status"]),
                     order(seg["status"]), seg["pct"], f"{site}/?element={quote(gid)}&date={snap}"])
    counts["elements.csv"] = write("elements.csv", header, rows)

    # 6. progress_reports.csv – the raw progress history (who reported what, from which file)
    header = ["construction", "task_code", "task_name", "contractor", "report_date", "percent_complete",
              "actual_start", "actual_end", "actual_cost", "remarks", "reported_by", "source_file",
              "source_version", "viewer_url"]
    rows = []
    for t in tasks:
        for h in sorted(t["history"], key=lambda x: x["report_date"]):
            src = h.get("source") or {}
            rows.append([code, t["task_code"], t["task_name"], t["contractor"], h["report_date"],
                         h["percent_complete"], h["actual_start"], h["actual_end"], h["actual_cost"], h["remarks"],
                         h["reported_by"], src.get("file"), src.get("version"),
                         task_link(t["task_code"], h["report_date"])])
    counts["progress_reports.csv"] = write("progress_reports.csv", header, rows)

    for f, n in counts.items():
        print(f"{f:26s} {n:6d} rows")
    print(f"snapshot {snap}, {len(days)} days ({days[0]} .. {days[-1]}), site {site} -> {OUT}")


if __name__ == "__main__":
    main()
