"""Build sample data for construction1 from the public Duplex IFC.

What it does (sample preparation only, not application code):
1. Reads the original Revit-exported IFC as STEP text (no IfcOpenShell needed).
2. Assigns a schedule task code to elements by storey + IFC class, the same
   way a BIM engineer would fill the property in Revit before export.
3. Writes the codes into the IFC as a custom property set
   `4DBIM_Schedule.TaskCode` (one IfcPropertySet per task code).
4. Writes schedule.csv and progress.csv with the fixed column formats.

Usage: python build_sample.py
"""
import csv
import re
import uuid
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "scripts" / "sample_data" / "source" / "Duplex_A_20110907.ifc"
OUT_DIR = ROOT / "data" / "construction1"
OUT_IFC = OUT_DIR / "ifc" / "model.ifc"
OUT_SCHEDULE = OUT_DIR / "schedule" / "schedule.csv"
OUT_PROGRESS = OUT_DIR / "progress" / "progress.csv"

PSET_NAME = "4DBIM_Schedule"
PROP_NAME = "TaskCode"

ENTITY_RE = re.compile(r"^#(\d+)\s*=\s*([A-Z0-9_]+)\s*\((.*)\)$", re.S)
IFC_B64 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$"

# storey name -> short level code
STOREYS = {"T/FDN": "FDN", "Level 1": "L1", "Level 2": "L2", "Roof": "RF"}

# (level code, IFC class) -> task code. Children of an aggregate (stair
# flights, railings, roof slabs) inherit the code of their parent.
RULES = {
    ("FDN", "IFCFOOTING"): "T-FDN-FTG",
    ("FDN", "IFCWALLSTANDARDCASE"): "T-FDN-WAL",
    ("L1", "IFCSLAB"): "T-L1-SLB",
    ("L1", "IFCWALLSTANDARDCASE"): "T-L1-WAL",
    ("L1", "IFCBEAM"): "T-L1-BEM",
    ("L1", "IFCSTAIR"): "T-L1-STR",
    ("L1", "IFCDOOR"): "T-L1-DRW",
    ("L1", "IFCWINDOW"): "T-L1-DRW",
    ("L1", "IFCCOVERING"): "T-L1-FIN",
    ("L2", "IFCSLAB"): "T-L2-SLB",
    ("L2", "IFCWALLSTANDARDCASE"): "T-L2-WAL",
    ("L2", "IFCWALL"): "T-L2-WAL",
    ("L2", "IFCBEAM"): "T-L2-BEM",
    ("L2", "IFCDOOR"): "T-L2-DRW",
    ("L2", "IFCWINDOW"): "T-L2-DRW",
    ("L2", "IFCCOVERING"): "T-L2-FIN",
    ("RF", "IFCWALLSTANDARDCASE"): "T-RF-PAR",
    ("RF", "IFCROOF"): "T-RF-ROF",
    ("RF", "IFCWINDOW"): "T-RF-ROF",
}

# task_code, task_name, wbs, planned_start, planned_end, planned_cost, contractor
SCHEDULE = [
    ("T-SITE-MOB", "Site mobilisation and setup", "1.1", "2026-08-03", "2026-08-14", 8000, "Main Contractor"),
    ("T-FDN-FTG", "Foundation footings", "2.1", "2026-08-17", "2026-09-04", 42000, "ABC Civil Works"),
    ("T-FDN-WAL", "Foundation walls", "2.2", "2026-09-07", "2026-09-25", 38000, "ABC Civil Works"),
    ("T-L1-SLB", "Level 1 slabs", "3.1", "2026-09-28", "2026-10-09", 55000, "ABC Civil Works"),
    ("T-L1-WAL", "Level 1 walls", "3.2", "2026-10-12", "2026-10-30", 61000, "XYZ Masonry"),
    ("T-L1-BEM", "Level 1 beams", "3.3", "2026-10-26", "2026-11-27", 24000, "Steel Frame Ltd"),
    ("T-L1-STR", "Level 1 stairs", "3.4", "2026-10-19", "2026-11-13", 18000, "Steel Frame Ltd"),
    ("T-L1-DRW", "Level 1 doors and windows", "3.5", "2026-11-02", "2026-12-04", 33000, "Glaze & Door Co"),
    ("T-L1-FIN", "Level 1 finishes", "3.6", "2026-12-07", "2026-12-24", 29000, "Interior Finishers"),
    ("T-L2-SLB", "Level 2 slabs", "4.1", "2026-11-09", "2026-11-27", 52000, "ABC Civil Works"),
    ("T-L2-WAL", "Level 2 walls", "4.2", "2026-11-30", "2026-12-18", 60000, "XYZ Masonry"),
    ("T-L2-BEM", "Level 2 beams", "4.3", "2026-12-14", "2027-01-08", 23000, "Steel Frame Ltd"),
    ("T-L2-DRW", "Level 2 doors and windows", "4.4", "2027-01-04", "2027-01-29", 41000, "Glaze & Door Co"),
    ("T-L2-FIN", "Level 2 finishes", "4.5", "2027-02-01", "2027-02-19", 31000, "Interior Finishers"),
    ("T-RF-PAR", "Roof parapet walls", "5.1", "2027-01-11", "2027-01-22", 12000, "XYZ Masonry"),
    ("T-RF-ROF", "Roof structure and skylights", "5.2", "2027-01-18", "2027-02-12", 47000, "Roofing Pros"),
]

# task_code, report_date, percent_complete, actual_start, actual_end, actual_cost, remarks, reported_by
# Status as of 2026-11-18 (stall threshold 7 days):
#   T-SITE-MOB, T-FDN-FTG done on time; T-FDN-WAL done 3 days late; T-L1-SLB done late;
#   T-L1-WAL done early; T-L1-BEM in progress on track; T-L1-STR delayed (past end, 60%);
#   T-L1-DRW stalled (no change since 2026-11-06); T-L2-SLB in progress; rest not started.
PROGRESS = [
    ("T-SITE-MOB", "2026-08-14", 100, "2026-08-03", "2026-08-14", 7800, "Site office and fencing ready", "site.engineer@example.com"),
    ("T-FDN-FTG", "2026-08-24", 40, "2026-08-17", "", 15000, "Excavation complete", "site.engineer@example.com"),
    ("T-FDN-FTG", "2026-09-04", 100, "2026-08-17", "2026-09-04", 43500, "Footings poured", "site.engineer@example.com"),
    ("T-FDN-WAL", "2026-09-18", 70, "2026-09-07", "", 26000, "Formwork on east side", "site.engineer@example.com"),
    ("T-FDN-WAL", "2026-09-28", 100, "2026-09-07", "2026-09-28", 39500, "Completed 3 days late due to rain", "site.engineer@example.com"),
    ("T-L1-SLB", "2026-10-05", 50, "2026-09-29", "", 27000, "Rebar fixing", "site.engineer@example.com"),
    ("T-L1-SLB", "2026-10-14", 100, "2026-09-29", "2026-10-14", 57000, "Slab cured", "site.engineer@example.com"),
    ("T-L1-WAL", "2026-10-21", 55, "2026-10-12", "", 33000, "", "site.engineer@example.com"),
    ("T-L1-WAL", "2026-10-28", 100, "2026-10-12", "2026-10-28", 60000, "Finished 2 days early", "site.engineer@example.com"),
    ("T-L1-BEM", "2026-11-06", 30, "2026-10-26", "", 7000, "", "site.engineer@example.com"),
    ("T-L1-BEM", "2026-11-17", 65, "2026-10-26", "", 15500, "Steel delivery received", "site.engineer@example.com"),
    ("T-L1-STR", "2026-11-02", 40, "2026-10-20", "", 7000, "", "site.engineer@example.com"),
    ("T-L1-STR", "2026-11-16", 60, "2026-10-20", "", 11000, "Waiting for handrail parts", "site.engineer@example.com"),
    ("T-L1-DRW", "2026-11-06", 40, "2026-11-02", "", 13000, "Window frames installed", "site.engineer@example.com"),
    ("T-L2-SLB", "2026-11-13", 15, "2026-11-10", "", 8000, "Shuttering started", "site.engineer@example.com"),
    ("T-L2-SLB", "2026-11-17", 35, "2026-11-10", "", 18000, "", "site.engineer@example.com"),
]


def new_guid():
    """22-char IFC GlobalId from a random UUID."""
    n = uuid.uuid4().int
    chars = []
    for _ in range(22):
        chars.append(IFC_B64[n % 64])
        n //= 64
    return "".join(reversed(chars))


def parse(text):
    data = text.split("DATA;", 1)[1].rsplit("ENDSEC;", 1)[0]
    ents = {}
    for stmt in data.split(";\n"):
        m = ENTITY_RE.match(stmt.strip())
        if m:
            ents[int(m.group(1))] = (m.group(2), m.group(3))
    return ents


def refs(args):
    return [int(r) for r in re.findall(r"#(\d+)", args)]


def assign_codes(ents):
    storey_level = {}
    for i, (t, a) in ents.items():
        if t == "IFCBUILDINGSTOREY":
            name = a.split(",")[2].strip("'")
            if name in STOREYS:
                storey_level[i] = STOREYS[name]

    element_level = {}
    for t, a in ents.values():
        if t == "IFCRELCONTAINEDINSPATIALSTRUCTURE":
            r = refs(a)
            structure = r[-1]
            if structure in storey_level:
                for m in r[1:-1]:  # r[0] is owner history
                    element_level[m] = storey_level[structure]

    codes = {}
    for eid, level in element_level.items():
        cls = ents[eid][0]
        code = RULES.get((level, cls))
        if code:
            codes[eid] = code

    # aggregate children inherit the parent's code
    changed = True
    while changed:
        changed = False
        for t, a in ents.values():
            if t == "IFCRELAGGREGATES":
                r = refs(a)
                parent, children = r[1], r[2:]
                if parent in codes:
                    for c in children:
                        if c not in codes:
                            codes[c] = codes[parent]
                            changed = True
    return codes


def inject(text, ents, codes):
    owner_history = next(i for i, (t, _) in ents.items() if t == "IFCOWNERHISTORY")
    next_id = max(ents) + 1
    by_code = defaultdict(list)
    for eid, code in codes.items():
        by_code[code].append(eid)

    lines = []
    for code in sorted(by_code):
        prop_id, pset_id, rel_id = next_id, next_id + 1, next_id + 2
        next_id += 3
        members = ",".join(f"#{e}" for e in sorted(by_code[code]))
        lines.append(f"#{prop_id}=IFCPROPERTYSINGLEVALUE('{PROP_NAME}',$,IFCLABEL('{code}'),$);")
        lines.append(f"#{pset_id}=IFCPROPERTYSET('{new_guid()}',#{owner_history},'{PSET_NAME}',$,(#{prop_id}));")
        lines.append(f"#{rel_id}=IFCRELDEFINESBYPROPERTIES('{new_guid()}',#{owner_history},$,$,({members}),#{pset_id});")

    head, tail = text.rsplit("ENDSEC;", 1)
    return head.rstrip() + "\n" + "\n".join(lines) + "\nENDSEC;" + tail, by_code


def write_csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def main():
    text = SRC.read_text(encoding="utf-8", errors="replace")
    ents = parse(text)
    codes = assign_codes(ents)
    out_text, by_code = inject(text, ents, codes)
    OUT_IFC.parent.mkdir(parents=True, exist_ok=True)
    OUT_IFC.write_text(out_text, encoding="utf-8")

    write_csv(OUT_SCHEDULE,
              ["task_code", "task_name", "wbs", "planned_start", "planned_end", "planned_cost", "contractor"],
              SCHEDULE)
    write_csv(OUT_PROGRESS,
              ["task_code", "report_date", "percent_complete", "actual_start", "actual_end",
               "actual_cost", "remarks", "reported_by"],
              PROGRESS)

    for code in sorted(by_code):
        print(f"{code}: {len(by_code[code])} elements")
    print(f"total coded elements: {len(codes)}")


if __name__ == "__main__":
    main()
