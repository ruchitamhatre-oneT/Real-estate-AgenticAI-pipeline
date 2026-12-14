"""
JOB re-01-bronze - BRONZE INGEST  (Glue 5.1, PySpark)

raw files in S3:   raw/construction/<table>/*.csv
                   raw/real-estate/<table>/*.csv   (customers = JSON lines)
        -> Iceberg tables in S3 Tables:  s3t_catalog.bronze.con_<table> / .re_<table>

  * Bronze = data kept AS-IS (every column stays a string) + 2 metadata columns:
      source_file          full S3 path of the file the row came from
      ingestion_timestamp  when this job loaded the row
    (+ ingest_date, derived from ingestion_timestamp, used only as the partition)
  * Incremental loading: only NEW files, or files RE-UPLOADED with the same
    name (S3 modified time newer than the file's last ingestion_timestamp).
    Bronze keeps every version -> full history; Silver picks the latest row
    per key using ingestion_timestamp for its upserts (MERGE).
  * New columns in a source file are added to the Bronze table (schema evolution)
    Phase 1: projects / bookings / payment_schedule are re-uploaded with extra columns
    (spv_id, registration_date, milestone_id ...) and 10 new real-estate feeds are added.
  * broadcast() on the small "last load per file" lookup
  * coalesce(1): write ONE file per table per run instead of many tiny files

Job parameters: --datalake-formats iceberg (required)
                --RAW_BUCKET <bucket> (optional, default re-lakehouse-raw-ot)
Spark / Iceberg settings are in SPARK_CONF below (no --conf needed).
"""
import os
import sys

import boto3
from awsglue.context import GlueContext
from awsglue.job import Job
from awsglue.utils import getResolvedOptions
from pyspark import SparkConf
from pyspark.context import SparkContext
from pyspark.sql import DataFrame
from pyspark.sql import functions as F
from pyspark.sql.utils import AnalysisException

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

RAW = f"s3://{RAW_BUCKET}/raw"
BRONZE = "s3t_catalog.bronze"


def preflight() -> None:
    """Fail fast with a clear message if Spark cannot reach the S3 Tables catalog,
    instead of every table failing with the same hidden error."""
    print("spark.sql.extensions =", spark.conf.get("spark.sql.extensions", "NOT SET"))
    print("s3t_catalog.glue.id  =", spark.conf.get("spark.sql.catalog.s3t_catalog.glue.id", "NOT SET"))
    try:
        namespaces = [r[0] for r in spark.sql("SHOW NAMESPACES IN s3t_catalog").collect()]
    except Exception as err:
        msg = str(err).splitlines()[0][:400]
        raise RuntimeError(
            f"Cannot open catalog s3t_catalog ({ACCOUNT_ID}:s3tablescatalog/{TABLE_BUCKET}): {msg}. "
            "Check: job parameter --datalake-formats = iceberg; S3 Tables 'Integration with AWS "
            "analytics services' is enabled in this account/region; the job role has Lake Formation "
            "permissions on the s3tablescatalog and IAM glue:*/s3tables:* access.") from None
    print("namespaces in s3t_catalog:", namespaces)
    if "bronze" not in namespaces:
        raise RuntimeError(
            f"Namespace 'bronze' not found in table bucket {TABLE_BUCKET} (found {namespaces}). "
            "Create it: S3 console -> Table buckets -> " + TABLE_BUCKET + " -> Create namespace 'bronze' "
            "(also 'silver' and 'gold'), then grant the job role CREATE_TABLE / ALL on it in Lake Formation.")


preflight()


def table_exists(name: str) -> bool:
    try:
        spark.table(name)
        return True
    except Exception:
        return False


def ingest(df: DataFrame, table: str) -> None:
    full_name = f"{BRONZE}.{table}"

    # A source file can carry its own "source_file" column (con_4d_progress_reports does).
    # Rename it so it cannot clash with the metadata column added below.
    if "source_file" in df.columns:
        df = df.withColumnRenamed("source_file", "report_source_file")

    # 1) Bronze keeps raw values: cast every column to string.
    #    From Spark's hidden _metadata column take the file path (audit) and the
    #    file's S3 "last modified" time (used only for the incremental check).
    df = df.select(
        *[F.col(c).cast("string").alias(c) for c in df.columns],
        F.col("_metadata.file_path").alias("source_file"),
        F.col("_metadata.file_modification_time").alias("file_mtime"),
    )

    # 2) Metadata columns: when the row was loaded (+ partition column)
    df = (df.withColumn("ingestion_timestamp", F.current_timestamp())
            .withColumn("ingest_date", F.to_date("ingestion_timestamp")))

    exists = table_exists(full_name)
    column_order = df.columns      # the join below moves source_file to the front

    # 3) Incremental: load a file only if
    #      a) it was never loaded before, OR
    #      b) it was RE-UPLOADED (same name) after its last load,
    #         i.e. file modified time > last ingestion_timestamp of that file.
    #    One row per file -> tiny table -> broadcast it (no shuffle).
    if exists:
        last_load = (spark.table(full_name)
                     .groupBy("source_file")
                     .agg(F.max("ingestion_timestamp").alias("last_ingestion_timestamp")))
        df = (df.join(F.broadcast(last_load), on="source_file", how="left")
                .filter(F.col("last_ingestion_timestamp").isNull()
                        | (F.col("file_mtime") > F.col("last_ingestion_timestamp")))
                .drop("last_ingestion_timestamp")
                .select(*column_order))   # Iceberg appends need the table's column order
    df = df.drop("file_mtime")   # not stored in Bronze

    new_rows = df.count()
    print(f"[bronze.{table}] new rows to ingest: {new_rows}")
    if new_rows == 0:
        return

    # 4) COALESCE: shrink to 1 partition -> 1 output file per run.
    df = df.coalesce(1)

    # 5) Write to Iceberg (create the first time, append afterwards).
    #    accept-any-schema + mergeSchema: if a source file gains a column,
    #    Iceberg adds it to the table instead of failing the load.
    if exists:
        df.writeTo(full_name).option("mergeSchema", "true").append()
    else:
        (df.writeTo(full_name)
           .using("iceberg")
           .partitionedBy(F.col("ingest_date"))
           .tableProperty("write.spark.accept-any-schema", "true")
           .create())
    print(f"[bronze.{table}] total rows now: {spark.table(full_name).count()}")


TABLES = {
    "construction": ["projects", "activities", "milestones", "progress_monthly", "budget_lines",
                     "vendors", "cost_transactions", "progress_billing", "change_orders",
                     "labor_timesheets", "safety_incidents", "equipment", "equipment_usage",
                     "material_deliveries", "rfis", "quality_inspections",
                     # 4D BIM feeds (raw/construction/4d_*/ -> bronze con_4d_*)
                     "4d_schedule", "4d_elements", "4d_kpi_daily", "4d_level_status", "4d_progress_reports",
                     "4d_tasks", "4d_task_status_daily"],
    "real-estate":  ["projects", "units", "agents", "customers", "leads", "site_visits",
                     "bookings", "payment_schedule", "collections", "handovers",
                     # Phase 1 feeds (a missing folder is skipped, so upload order does not matter)
                     "legal_entities", "land_parcels", "rera_registrations", "approvals",
                     "campaigns", "demand_letters", "escrow_transactions", "home_loans",
                     "snags", "market_rates",
                     # customer service tickets (dummy until a real feed exists)
                     "service_tickets"],
    # New domains (dummy data until real feeds exist). Raw folders: raw/finance/<topic>/, raw/corporate/<topic>/
    "finance":      ["cash_position", "debt_facilities", "capex_monthly", "valuation_inputs", "acquisitions"],
    "corporate":    ["fy_targets", "strategic_initiatives", "market_expansion", "risk_indicators"],
}
PREFIX = {"construction": "con", "real-estate": "re", "finance": "fin", "corporate": "corp"}
JSON_TABLES = {"customers"}

failed, skipped, errors = [], [], {}
for domain, names in TABLES.items():
    prefix = PREFIX[domain]
    for name in names:
        table = f"{prefix}_{name}"
        path = f"{RAW}/{domain}/{name}/"
        try:
            if name in JSON_TABLES:
                df = spark.read.json(path)
            else:
                df = (spark.read.option("header", "true")
                                .option("inferSchema", "false")   # keep raw strings
                                .csv(path))
        except AnalysisException as err:
            if "PATH_NOT_FOUND" in str(err) or "Path does not exist" in str(err):
                print(f"[bronze.{table}] no folder {path} - skipped")
                skipped.append(table)
                continue
            print(f"[bronze.{table}] FAILED to read: {err}")
            failed.append(table)
            errors[table] = "read: " + str(err).splitlines()[0][:300]
            continue
        try:
            ingest(df, table)
        except Exception as err:          # one bad table must not stop the others
            print(f"[bronze.{table}] FAILED: {err}")
            failed.append(table)
            errors[table] = str(err).splitlines()[0][:300]

print(f"Bronze done. skipped (no folder): {skipped or 'none'}   failed: {failed or 'none'}")
if failed:
    first = failed[0]                                   # show the real cause in Run details
    raise RuntimeError(f"Bronze failed for {len(failed)} table(s): {failed}. "
                       f"First error ({first}): {errors.get(first, 'see logs')}")
if len(skipped) == sum(len(n) for n in TABLES.values()):
    raise RuntimeError(f"No table folders found under {RAW}/ - expected e.g. "
                       f"{RAW}/construction/projects/projects.csv. Check the S3 folder layout.")
job.commit()
