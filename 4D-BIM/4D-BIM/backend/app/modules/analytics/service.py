"""Amazon QuickSight integration (ANALYTICS_DRIVER=quicksight).

Data path : export Parquet to s3://<bucket>/_analytics/... → Glue/Athena tables → QuickSight SPICE
            → CreateIngestion after each export.
Embed path: our API (IAM role) requests a short-lived embed URL; row-level security uses the
            session tag `construction`.
"""
import io
import uuid
from datetime import date

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import NotConfigured
from app.core.logging import get_logger
from app.integrations.storage import get_storage
from app.integrations.storage.keys import analytics_key
from app.modules.constructions.models import Construction
from app.modules.matching.service import load_elements
from app.modules.status import engine
from app.modules.status.service import load_tasks, rules_for

log = get_logger(__name__)


def client_config() -> dict:
    return {"driver": settings.analytics_driver,
            "quicksight_enabled": settings.analytics_driver == "quicksight"}


def _qs():
    import boto3

    return boto3.client("quicksight", region_name=settings.aws_region)


def embed_url(c: Construction) -> str:
    if settings.analytics_driver != "quicksight" or not (settings.quicksight_account_id and
                                                         settings.quicksight_dashboard_id):
        raise NotConfigured("QuickSight is not configured; the built-in dashboard is used")
    account, dash = settings.quicksight_account_id, settings.quicksight_dashboard_id
    arn = f"arn:aws:quicksight:{settings.aws_region}:{account}:dashboard/{dash}"
    client = _qs()
    if settings.quicksight_embed_mode == "anonymous":
        resp = client.generate_embed_url_for_anonymous_user(
            AwsAccountId=account, Namespace=settings.quicksight_namespace, SessionLifetimeInMinutes=60,
            AuthorizedResourceArns=[arn],
            ExperienceConfiguration={"Dashboard": {"InitialDashboardId": dash}},
            SessionTags=[{"Key": "construction", "Value": c.code}],
            AllowedDomains=settings.cors_origin_list,
        )
    else:
        if not settings.quicksight_user_arn:
            raise NotConfigured("QUICKSIGHT_USER_ARN is required for registered embedding")
        resp = client.generate_embed_url_for_registered_user(
            AwsAccountId=account, SessionLifetimeInMinutes=60, UserArn=settings.quicksight_user_arn,
            ExperienceConfiguration={"Dashboard": {"InitialDashboardId": dash}},
            AllowedDomains=settings.cors_origin_list,
        )
    return resp["EmbedUrl"]


def export(db: Session, c: Construction, as_of: date) -> dict:
    """Write Parquet snapshots for Athena and refresh the QuickSight datasets."""
    import pyarrow as pa
    import pyarrow.parquet as pq

    tasks, data, _ = load_tasks(db, c)
    rules = rules_for(c)
    task_rows, status_rows = [], []
    states = {}
    for t in tasks:
        s = engine.task_state(data[t.task_code], as_of, rules)
        states[t.task_code] = s
        task_rows.append({
            "construction": c.code, "task_code": t.task_code, "task_name": t.task_name, "wbs": t.wbs,
            "contractor": t.contractor, "planned_start": t.planned_start, "planned_end": t.planned_end,
            "baseline_start": t.baseline_start, "baseline_end": t.baseline_end,
            "planned_cost": float(t.planned_cost or 0), "in_current_schedule": t.in_current_schedule,
            "status": s.status, "percent_complete": s.pct, "planned_percent": s.planned_pct,
            "actual_cost": s.actual_cost or 0.0, "as_of": as_of,
        })
    el_rows = []
    for e in load_elements(db, c).values():
        if not e.has_geometry:
            continue
        pairs = [(data[x], states[x]) for x in e.codes if x in data]
        st, pct = engine.combine(pairs)
        el_rows.append({"construction": c.code, "global_id": e.global_id, "ifc_class": e.ifc_class,
                        "name": e.name, "level": e.level, "task_codes": ";".join(e.codes)})
        status_rows.append({"construction": c.code, "date": as_of, "global_id": e.global_id, "level": e.level,
                            "status": st, "percent_complete": pct})

    storage = get_storage()

    def write(rows: list[dict], key: str) -> None:
        buf = io.BytesIO()
        pq.write_table(pa.Table.from_pylist(rows), buf)
        storage.put_bytes(key, buf.getvalue(), "application/octet-stream")

    write(task_rows, analytics_key("tasks", c.code))
    write(el_rows, analytics_key("elements", c.code))
    write(status_rows, analytics_key("status_daily", c.code, date=as_of.isoformat()))

    ingested = []
    if settings.analytics_driver == "quicksight" and settings.quicksight_account_id:
        client = _qs()
        for ds in [d.strip() for d in settings.quicksight_dataset_ids.split(",") if d.strip()]:
            client.create_ingestion(AwsAccountId=settings.quicksight_account_id, DataSetId=ds,
                                    IngestionId=f"bim4d-{uuid.uuid4().hex[:20]}")
            ingested.append(ds)
    log.info("analytics_exported", construction=c.code, tasks=len(task_rows), elements=len(el_rows),
             ingested=ingested)
    return {"tasks": len(task_rows), "elements": len(el_rows), "ingested": ingested}
