"""
JOB re-03-gold - GOLD REFRESH  (Glue 5.1, PySpark)

Refreshes the 22 Iceberg materialized views (10 original + 12 Phase 1) in s3t_catalog.gold after Silver changes.
The views are created ONCE with re_gold_notebook.txt; this job only refreshes them.

  * REFRESH MATERIALIZED VIEW without FULL = incremental where possible
    (views over one table with a simple GROUP BY). Views with LEFT JOINs fall back
    to a full refresh automatically.
  * Proof it was incremental: search the CloudWatch log for "Executed Incremental Refresh".
  * A missing or broken view does not stop the others; the job fails at the end.

Job parameters: --datalake-formats iceberg  (required; Spark / Iceberg settings are in SPARK_CONF below, no --conf needed)
"""
import os
import sys

import boto3
from awsglue.context import GlueContext
from awsglue.job import Job
from awsglue.utils import getResolvedOptions
from pyspark import SparkConf
from pyspark.context import SparkContext

args = getResolvedOptions(sys.argv, ["JOB_NAME"])
# ---------------------------------------------------------------- settings
# No account-specific values in code. Optional job parameters (Glue -> Job details -> Job parameters):
#   --ACCOUNT_ID    default: the account the job runs in (STS)
#   --REGION        default: the job's region
#   --TABLE_BUCKET  S3 table bucket with the bronze / silver / gold namespaces (default re-lakehouse-ot)
#   --RAW_BUCKET    general purpose bucket: raw files and the MV warehouse (default re-lakehouse-raw-ot)
# Still required: --datalake-formats iceberg (loads the Iceberg jars).


def optional_arg(name, default=None):
    """Value of job parameter --<name> if the job was started with it, else default."""
    if f"--{name}" in sys.argv:
        return getResolvedOptions(sys.argv, [name])[name]
    return default


REGION = (optional_arg("REGION") or os.environ.get("AWS_REGION")
          or os.environ.get("AWS_DEFAULT_REGION") or boto3.session.Session().region_name)
if not REGION:
    raise RuntimeError("Cannot tell the AWS region: pass --REGION")
ACCOUNT_ID = optional_arg("ACCOUNT_ID") or boto3.client("sts", region_name=REGION).get_caller_identity()["Account"]
TABLE_BUCKET = optional_arg("TABLE_BUCKET", "re-lakehouse-ot")
RAW_BUCKET = optional_arg("RAW_BUCKET", "re-lakehouse-raw-ot")
WAREHOUSE = f"s3://{RAW_BUCKET}/mv-warehouse/"
print(f"settings: account={ACCOUNT_ID} region={REGION} table_bucket={TABLE_BUCKET} raw_bucket={RAW_BUCKET}")

# ---------------------------------------------------------------- Spark / Iceberg config
# Set here instead of the Glue console "--conf" job parameter. These must be set BEFORE
# the SparkContext starts (spark.sql.extensions cannot be changed afterwards).
SPARK_CONF = {
    "spark.sql.extensions": "org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions",
    "spark.sql.catalog.s3t_catalog": "org.apache.iceberg.spark.SparkCatalog",
    "spark.sql.catalog.s3t_catalog.type": "glue",
    "spark.sql.catalog.s3t_catalog.glue.id": f"{ACCOUNT_ID}:s3tablescatalog/{TABLE_BUCKET}",
    "spark.sql.catalog.s3t_catalog.glue.account-id": ACCOUNT_ID,
    "spark.sql.catalog.s3t_catalog.glue.region": REGION,
    "spark.sql.catalog.s3t_catalog.warehouse": WAREHOUSE,
    "spark.sql.catalog.s3t_catalog.glue.skip-name-validation": "true",
    "spark.sql.catalog.glue_catalog.glue.skip-name-validation": "true",
    "spark.sql.defaultCatalog": "s3t_catalog",
    "spark.sql.optimizer.answerQueriesWithMVs.enabled": "true",
    "spark.sql.materializedViews.metadataCache.enabled": "true",
    "spark.sql.optimizer.incrementalMVRefresh.enabled": "true",
    "spark.sql.optimizer.incrementalMVRefresh.deltaThresholdCheckEnabled": "false",
}
conf = SparkConf()
for key, value in SPARK_CONF.items():
    conf.set(key, value)
sc = SparkContext(conf=conf)
glue_context = GlueContext(sc)
spark = glue_context.spark_session
job = Job(glue_context)
job.init(args["JOB_NAME"], args)

GOLD = "s3t_catalog.gold"
VIEWS = [
    # construction
    "con_project_scorecard", "con_scurve_monthly", "con_cost_monthly", "con_milestones",
    # real estate
    "re_inventory_summary", "re_sales_monthly", "re_sales_funnel",
    "re_installments", "re_possessions", "re_collections_monthly",
    # Phase 1 - from data we already had
    "con_delay_drivers", "con_vendor_scorecard", "re_cancellation_drivers",
    "re_absorption_monthly", "con_hse_quality",
    # Phase 1 - from the new feeds
    "re_channel_roi", "re_price_vs_market", "re_demand_to_receipt", "fin_project_cashflow", 
    "re_loan_pipeline", "cmp_rera_compliance", "re_land_bank", 
    "fin_project_kpi_monthly", "con_schedule_kpi", "fin_company_pnl_monthly", "fin_cashflow_liquidity_monthly",
    "risk_early_warning_monthly", "fin_capital_value_kpi",
    # 4D BIM
    "con_4d_progress_kpi", "con_4d_task_status", "con_4d_task_status_daily", "con_4d_level_progress", "con_4d_element_status",
    "con_4d_progress_history",
    # executive and customer service (dummy feeds)
    "fin_cash_position_monthly", "fin_debt_facilities", "fin_capex_monthly", "fin_valuation_kpi", "fin_acquisitions",
    "corp_fy_targets", "corp_strategic_initiatives", "corp_market_expansion", "risk_indicator_definitions",
    "re_customer_service_summary"
]


def set_sql_log_level(level: str) -> None:
    """Turn DEBUG logs on/off for Spark SQL so the refresh type is logged."""
    try:
        jvm = sc._jvm
        jvm.org.apache.logging.log4j.core.config.Configurator.setLevel(
            "org.apache.spark.sql", jvm.org.apache.logging.log4j.Level.toLevel(level))
    except Exception as err:      # logging is a nice-to-have, never fail the job
        print(f"Could not change log level: {err}")


print("Incremental refresh enabled:",
      spark.conf.get("spark.sql.optimizer.incrementalMVRefresh.enabled", "not set"))

failed = []
for view in VIEWS:
    name = f"{GOLD}.{view}"
    try:
        before = spark.table(name).count()
        set_sql_log_level("DEBUG")
        spark.sql(f"REFRESH MATERIALIZED VIEW {name}")      # no FULL -> incremental if possible
        set_sql_log_level("WARN")
        after = spark.table(name).count()
        print(f"[gold.{view}] refreshed: {before} -> {after} rows")
    except Exception as err:
        set_sql_log_level("WARN")
        print(f"[gold.{view}] FAILED: {err}")
        failed.append(view)

print(f"Gold done. failed: {failed or 'none'}")
if failed:
    raise RuntimeError(f"Gold refresh failed for: {failed}  (create missing views with re_gold_notebook.txt)")
job.commit()
