"""Inspect an IFC (STEP text) file without IfcOpenShell.

Prints storeys and, per storey, element counts by IFC class.
Used only to prepare sample data. Usage: python inspect_ifc.py <file.ifc>
"""
import re
import sys
from collections import Counter, defaultdict

ENTITY_RE = re.compile(r"^#(\d+)\s*=\s*([A-Z0-9_]+)\s*\((.*)\);\s*$", re.S)
ELEMENT_CLASSES = {
    "IFCWALL", "IFCWALLSTANDARDCASE", "IFCSLAB", "IFCCOLUMN", "IFCBEAM",
    "IFCDOOR", "IFCWINDOW", "IFCSTAIR", "IFCSTAIRFLIGHT", "IFCRAILING",
    "IFCROOF", "IFCCOVERING", "IFCFOOTING", "IFCMEMBER", "IFCPLATE",
    "IFCCURTAINWALL", "IFCFURNISHINGELEMENT", "IFCBUILDINGELEMENTPROXY",
}


def read_entities(path):
    text = open(path, encoding="utf-8", errors="replace").read()
    data = text.split("DATA;", 1)[1].rsplit("ENDSEC;", 1)[0]
    entities = {}
    for stmt in data.split(";\n"):
        m = ENTITY_RE.match(stmt.strip() + ";")
        if m:
            entities[int(m.group(1))] = (m.group(2), m.group(3))
    return entities


def main(path):
    ents = read_entities(path)
    storeys = {i: a.split(",")[2] for i, (t, a) in ents.items() if t == "IFCBUILDINGSTOREY"}
    contained = defaultdict(list)
    for t, a in ents.values():
        if t == "IFCRELCONTAINEDINSPATIALSTRUCTURE":
            refs = re.findall(r"#(\d+)", a)
            structure, members = int(refs[-1]), [int(r) for r in refs[:-1]]
            contained[structure].extend(members)
    print("entities:", len(ents))
    print("totals:", Counter(t for t, _ in ents.values() if t in ELEMENT_CLASSES))
    for sid, name in storeys.items():
        c = Counter(ents[m][0] for m in contained[sid] if m in ents and ents[m][0] in ELEMENT_CLASSES)
        print(f"storey #{sid} {name}: {dict(c)}")


if __name__ == "__main__":
    main(sys.argv[1])
