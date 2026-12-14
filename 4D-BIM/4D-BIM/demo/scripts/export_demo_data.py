"""Export a static, read-only snapshot of one construction for the public demo site.

All numbers come from the running backend API, so every status, sentence and KPI is computed by the
real status engine (nothing is re-implemented in the demo).

Usage (local Docker stack running):
    python demo/scripts/export_demo_data.py --today 2026-11-18

Output: demo/web/public/demo-data/
    construction.json  timeline.json  tasks.json  elements.json  dashboard.json  model.glb
    day/YYYY-MM-DD.json   (task states + dashboard KPIs for every day of the timeline)
"""
import argparse
import http.cookiejar
import json
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "demo-data"

TASK_FIELDS = ("id", "task_code", "task_name", "wbs", "contractor", "planned_start", "planned_end",
               "baseline_start", "baseline_end", "planned_cost", "in_current_schedule")


class Api:
    def __init__(self, base: str, email: str, password: str):
        self.base = base.rstrip("/")
        parts = urllib.parse.urlsplit(self.base)
        self.origin = f"{parts.scheme}://{parts.netloc}"
        self.email, self.password = email, password
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.calls = 0

    def _open(self, method: str, url: str, body=None) -> bytes:
        data = json.dumps(body).encode() if body is not None else None
        headers = {"Content-Type": "application/json"} if data else {}
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        self.calls += 1
        with self.opener.open(req, timeout=120) as r:
            return r.read()

    def login(self) -> None:
        self._open("POST", f"{self.base}/auth/login", {"email": self.email, "password": self.password})

    def get(self, path: str, **query) -> dict:
        url = f"{self.base}{path}" + (f"?{urllib.parse.urlencode(query)}" if query else "")
        try:
            return json.loads(self._open("GET", url))["data"]
        except urllib.error.HTTPError as exc:
            if exc.code == 401:  # access token expired during a long export
                self.login()
                return json.loads(self._open("GET", url))["data"]
            raise

    def download(self, url: str) -> bytes:
        return self._open("GET", url if url.startswith("http") else self.origin + url)


def write(name: str, data) -> int:
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    path.write_bytes(raw)
    return len(raw)


def days(start: str, end: str):
    d, last = date.fromisoformat(start), date.fromisoformat(end)
    while d <= last:
        yield d.isoformat()
        d += timedelta(days=1)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--api", default="http://localhost:8000/api/v1")
    p.add_argument("--construction", default="construction1")
    p.add_argument("--email", default="viewer@oneture.com")
    p.add_argument("--password", default="Viewer@098")
    p.add_argument("--today", help="snapshot date shown as 'Today' in the demo (YYYY-MM-DD); default = server today")
    args = p.parse_args()

    api = Api(args.api, args.email, args.password)
    try:
        api.login()
    except urllib.error.URLError as exc:
        sys.exit(f"Cannot reach the backend at {args.api} ({exc}). Start the local stack: docker compose up -d")
    started = time.time()
    code = args.construction
    q = urllib.parse.quote

    c = api.get(f"/constructions/{code}")
    if not c.get("active_model") or c["active_model"]["status"] != "ready":
        sys.exit("The construction has no processed 3D model yet.")
    t = api.get(f"/constructions/{code}/timeline")
    today = args.today or t["today"]
    start, end = t["range"]["start"], t["range"]["end"]
    if not (start <= today <= end):
        sys.exit(f"--today {today} is outside the timeline range {start}..{end}")
    t["today"] = today

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    # construction header + 3D model
    write("construction.json", {
        "id": c["id"], "code": c["code"], "name": c["name"], "location": c["location"],
        "description": c["description"], "status": "ready", "stall_days": c["stall_days"],
        "late_start_enabled": c["late_start_enabled"], "task_code_fallback": c["task_code_fallback"],
        "msp_task_code_field": c["msp_task_code_field"], "active_model_version_id": c["active_model"]["id"],
        "active_model": {**c["active_model"], "status": "ready"},
        "snapshot_date": today, "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    })
    glb = api.get(f"/models/{c['active_model']['id']}/glb-url")
    (OUT / "model.glb").write_bytes(api.download(glb["url"]))
    write("timeline.json", t)

    # tasks: static fields + full progress history (with source file) + linked elements
    counts = {x["task_code"]: x["element_count"] for x in t["tasks"]}
    tasks = []
    for x in t["tasks"]:
        d = api.get(f"/constructions/{code}/tasks/{q(x['task_code'], safe='')}", as_of=today)
        tasks.append({**{k: d[k] for k in TASK_FIELDS}, "element_count": counts[x["task_code"]],
                      "history": [{k: v for k, v in h.items() if k != "after_as_of"} for h in d["history"]],
                      "global_ids": d["global_ids"]})
    write("tasks.json", tasks)

    # elements: IFC data + link (status itself comes from the timeline segments)
    elements = {}
    for row in t["elements"]:
        d = api.get(f"/constructions/{code}/elements/{q(row[0], safe='')}", as_of=today)
        elements[row[0]] = {"element": d["element"], "link": d["link"]}
    write("elements.json", elements)

    # one file per day: every task state + dashboard KPIs as of that day
    s_curve, statuses, n = None, None, 0
    for d in days(start, end):
        states = api.get(f"/constructions/{code}/tasks", as_of=d)
        dash = api.get(f"/constructions/{code}/dashboard", as_of=d)
        write(f"day/{d}.json", {
            "tasks": {x["task_code"]: x["state"] for x in states},
            "dashboard": {
                "kpis": dash["kpis"], "task_status_counts": dash["task_status_counts"],
                "element_status_counts": dash["element_status_counts"], "by_level": dash["by_level"],
                "attention": [x["task_code"] for x in dash["attention"]],
                "upcoming": [x["task_code"] for x in dash["upcoming"]],
            },
        })
        if d == today:
            s_curve, statuses = dash["s_curve"], dash["statuses"]
        n += 1
    for point in s_curve:  # no "actual" progress after the snapshot date
        if point["date"] > today:
            point["actual"] = None
    write("dashboard.json", {"s_curve": s_curve, "statuses": statuses})

    size = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"Exported {c['name']} ({code}) as of {today}: {len(tasks)} tasks, {len(elements)} elements, "
          f"{n} days, {size / 1024 / 1024:.1f} MB, {api.calls} API calls, {time.time() - started:.0f}s -> {OUT}")


if __name__ == "__main__":
    main()
