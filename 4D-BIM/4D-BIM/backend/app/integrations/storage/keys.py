"""Every storage key is built here so local folders and S3 always use the same layout:

    {construction}/ifc/{timestamp}_{name}.ifc
    {construction}/schedule/{timestamp}_{name}
    {construction}/progress/{timestamp}_{name}
    {construction}/processed/v{n}/model.glb | elements.json
    _analytics/{table}/construction={code}/...
"""
import re

from app.core.time import utcnow

_SAFE = re.compile(r"[^A-Za-z0-9._-]+")


def safe_filename(name: str) -> str:
    base = name.replace("\\", "/").split("/")[-1]
    cleaned = _SAFE.sub("_", base).strip("._") or "file"
    return cleaned[-120:]


def upload_key(construction_code: str, kind: str, original_name: str) -> str:
    stamp = utcnow().strftime("%Y%m%dT%H%M%S%fZ")
    return f"{construction_code}/{kind}/{stamp}_{safe_filename(original_name)}"


def processed_prefix(construction_code: str, version_no: int) -> str:
    return f"{construction_code}/processed/v{version_no}"


def glb_key(construction_code: str, version_no: int) -> str:
    return f"{processed_prefix(construction_code, version_no)}/model.glb"


def elements_key(construction_code: str, version_no: int) -> str:
    return f"{processed_prefix(construction_code, version_no)}/elements.json"


def analytics_key(table: str, construction_code: str, part: str = "part-0.parquet", date: str | None = None) -> str:
    date_part = f"/date={date}" if date else ""
    return f"_analytics/{table}/construction={construction_code}{date_part}/{part}"
