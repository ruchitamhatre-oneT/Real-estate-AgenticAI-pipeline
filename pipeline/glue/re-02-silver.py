"""
JOB re-02-silver - SILVER TRANSFORM  (Glue 5.1, PySpark)

s3t_catalog.bronze.con_* / re_*   (all strings, every version of every file)
        -> s3t_catalog.silver.con_* / re_*   (36 tables: typed, cleaned, de-duplicated, keys checked)
           Phase 1 added 10 tables (legal entities, land, registrations, approvals, campaigns,
           demand letters, escrow, home loans, snags, market rates) and new columns on
           re_projects, re_bookings and re_payment_schedule (added to existing tables automatically).
        -> s3t_catalog.silver.dq_rejects     (rows that failed a rule, with the reason)

Per table, in parent-before-child order:
  1. Type every column (dates accept yyyy-MM-dd and dd/MM/yyyy, money = decimal(18,2), ...)
     Text is trimmed, empty strings become NULL, re_leads.source is title-cased.
  2. Reject a row if: a key / required column is missing, a value cannot be converted
     to its type, or a foreign key points to a row that does not exist in Silver.
  3. De-duplicate: keep the newest version per primary key (latest ingestion_timestamp).
  4. Add derived columns that depend on AS_OF_DATE (days overdue, is_due, ...).
  5. UPSERT into Silver: only new or changed rows are MERGEd (unchanged rows untouched).
Rejected rows are written to silver.dq_rejects (replaced per table on every run).
After all tables: re_units.current_status is synced with active bookings.

Job parameters:
  --datalake-formats iceberg  (required; Spark / Iceberg settings are in SPARK_CONF below, no --conf needed)
  --AS_OF_DATE 2026-10-31   (optional; default = today. Use 2026-10-31 for the demo data)
"""
import os
import sys
from functools import reduce

import boto3
from awsglue.context import GlueContext
from awsglue.job import Job
from awsglue.utils import getResolvedOptions
from pyspark import SparkConf
from pyspark.context import SparkContext
from pyspark.sql import DataFrame, Window
from pyspark.sql import functions as F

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
AS_OF_DATE = optional_arg("AS_OF_DATE")   # e.g. 2026-10-31; default = today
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

spark.conf.set("spark.sql.shuffle.partitions", "4")            # small data -> few files
spark.conf.set("spark.sql.ansi.enabled", "false")              # bad cast -> NULL (then rejected), not a crash
spark.conf.set("spark.sql.legacy.timeParserPolicy", "CORRECTED")  # unparseable date -> NULL

BRONZE = "s3t_catalog.bronze"
SILVER = "s3t_catalog.silver"
REJECTS = f"{SILVER}.dq_rejects"
META = ["source_file", "ingestion_timestamp"]      # Bronze metadata carried into Silver
AS_OF = F.lit(AS_OF_DATE).cast("date") if AS_OF_DATE else F.current_date()
print(f"AS_OF_DATE = {AS_OF_DATE or 'today'}")

# ---------------------------------------------------------------- table spec
# Column order and types = schema document, section 5. Tables are listed parents first.
SPEC = {
    "con_projects": {
        "key": ["project_id"],
        "partition_month": None,
        "cols": [
            ("project_id", "string"),
            ("project_name", "string"),
            ("project_type", "string"),
            ("city", "string"),
            ("country", "string"),
            ("client_name", "string"),
            ("project_manager", "string"),
            ("contract_value_sar", "decimal(18,2)"),
            ("original_budget_sar", "decimal(18,2)"),
            ("start_date", "date"),
            ("planned_end_date", "date"),
            ("forecast_end_date", "date"),
            ("status", "string"),
            ("last_updated", "date"),
        ],
    },
    "con_vendors": {
        "key": ["vendor_id"],
        "partition_month": None,
        "cols": [
            ("vendor_id", "string"),
            ("vendor_name", "string"),
            ("vendor_category", "string"),
            ("city", "string"),
            ("rating", "int"),
        ],
    },
    "con_activities": {
        "key": ["activity_id"],
        "partition_month": None,
        "cols": [
            ("activity_id", "string"),
            ("project_id", "string"),
            ("phase", "string"),
            ("activity_name", "string"),
            ("weight_pct", "decimal(5,2)"),
            ("planned_start", "date"),
            ("planned_end", "date"),
            ("actual_start", "date"),
            ("actual_end", "date"),
            ("planned_pct_complete", "decimal(5,2)"),
            ("actual_pct_complete", "decimal(5,2)"),
            ("data_date", "date"),
        ],
    },
    "con_milestones": {
        "key": ["milestone_id"],
        "partition_month": None,
        "cols": [
            ("milestone_id", "string"),
            ("project_id", "string"),
            ("milestone_name", "string"),
            ("planned_date", "date"),
            ("forecast_date", "date"),
            ("actual_date", "date"),
            ("status", "string"),
        ],
    },
    "con_progress_monthly": {
        "key": ["project_id","month"],
        "partition_month": None,
        "cols": [
            ("project_id", "string"),
            ("month", "date"),
            ("planned_cum_pct", "decimal(5,2)"),
            ("actual_cum_pct", "decimal(5,2)"),
        ],
    },
    "con_budget_lines": {
        "key": ["project_id","cost_category"],
        "partition_month": None,
        "cols": [
            ("project_id", "string"),
            ("cost_category", "string"),
            ("budget_sar", "decimal(18,2)"),
        ],
    },
    "con_cost_transactions": {
        "key": ["txn_id"],
        "partition_month": "txn_date",
        "cols": [
            ("txn_id", "string"),
            ("project_id", "string"),
            ("txn_date", "date"),
            ("cost_category", "string"),
            ("vendor_id", "string"),
            ("amount_sar", "decimal(18,2)"),
            ("description", "string"),
        ],
    },
    "con_progress_billing": {
        "key": ["invoice_id"],
        "partition_month": "invoice_date",
        "cols": [
            ("invoice_id", "string"),
            ("project_id", "string"),
            ("invoice_date", "date"),
            ("billed_amount_sar", "decimal(18,2)"),
            ("certified_amount_sar", "decimal(18,2)"),
            ("retention_sar", "decimal(18,2)"),
            ("due_date", "date"),
            ("paid_amount_sar", "decimal(18,2)"),
            ("paid_date", "date"),
            ("invoice_status", "string"),
        ],
    },
    "con_change_orders": {
        "key": ["change_order_id"],
        "partition_month": None,
        "cols": [
            ("change_order_id", "string"),
            ("project_id", "string"),
            ("raised_date", "date"),
            ("decision_date", "date"),
            ("status", "string"),
            ("reason", "string"),
            ("amount_sar", "decimal(18,2)"),
            ("time_impact_days", "int"),
        ],
    },
    "con_labor_timesheets": {
        "key": ["project_id","week_start","trade"],
        "partition_month": "week_start",
        "cols": [
            ("project_id", "string"),
            ("week_start", "date"),
            ("trade", "string"),
            ("workers", "int"),
            ("manhours", "int"),
            ("overtime_hours", "int"),
        ],
    },
    "con_safety_incidents": {
        "key": ["incident_id"],
        "partition_month": None,
        "cols": [
            ("incident_id", "string"),
            ("project_id", "string"),
            ("incident_date", "date"),
            ("incident_type", "string"),
            ("severity", "string"),
            ("is_recordable", "int"),
            ("lost_days", "int"),
            ("root_cause", "string"),
        ],
    },
    "con_equipment": {
        "key": ["equipment_id"],
        "partition_month": None,
        "cols": [
            ("equipment_id", "string"),
            ("equipment_type", "string"),
            ("project_id", "string"),
            ("ownership", "string"),
            ("daily_rate_sar", "decimal(18,2)"),
        ],
    },
    "con_equipment_usage": {
        "key": ["equipment_id","month"],
        "partition_month": None,
        "cols": [
            ("equipment_id", "string"),
            ("project_id", "string"),
            ("month", "date"),
            ("hours_available", "int"),
            ("hours_used", "int"),
            ("hours_breakdown", "int"),
            ("fuel_litres", "int"),
        ],
    },
    "con_material_deliveries": {
        "key": ["po_id"],
        "partition_month": "order_date",
        "cols": [
            ("po_id", "string"),
            ("project_id", "string"),
            ("vendor_id", "string"),
            ("material", "string"),
            ("unit", "string"),
            ("quantity", "int"),
            ("unit_price_sar", "decimal(18,2)"),
            ("order_date", "date"),
            ("promised_date", "date"),
            ("delivered_date", "date"),
            ("delivery_status", "string"),
        ],
    },
    "con_rfis": {
        "key": ["rfi_id"],
        "partition_month": None,
        "cols": [
            ("rfi_id", "string"),
            ("project_id", "string"),
            ("discipline", "string"),
            ("priority", "string"),
            ("raised_date", "date"),
            ("closed_date", "date"),
            ("status", "string"),
        ],
    },
    "con_quality_inspections": {
        "key": ["inspection_id"],
        "partition_month": None,
        "cols": [
            ("inspection_id", "string"),
            ("project_id", "string"),
            ("inspection_date", "date"),
            ("inspection_type", "string"),
            ("result", "string"),
            ("rework_cost_sar", "decimal(18,2)"),
        ],
    },
    # ---- Phase 1: company -> SPV hierarchy and land bank (parents of re_projects)
    "re_legal_entities": {
        "key": ["entity_id"],
        "partition_month": None,
        "cols": [
            ("entity_id", "string"),
            ("entity_name", "string"),
            ("entity_type", "string"),            # Holding / SPV
            ("parent_entity_id", "string"),
            ("cr_number", "string"),
            ("incorporation_date", "date"),
        ],
    },
    "re_land_parcels": {
        "key": ["land_parcel_id"],
        "partition_month": None,
        "cols": [
            ("land_parcel_id", "string"),
            ("parcel_name", "string"),
            ("city", "string"),
            ("district", "string"),
            ("area_sqm", "decimal(12,2)"),
            ("permitted_far", "decimal(5,2)"),
            ("acquisition_mode", "string"),       # Outright / JDA
            ("acquisition_date", "date"),
            ("acquisition_cost_sar", "decimal(18,2)"),
            ("jda_partner", "string"),
            ("jda_share_pct", "decimal(5,2)"),
            ("title_status", "string"),
            ("spv_id", "string"),
            ("status", "string"),                 # Launched / Land bank
        ],
    },
    "re_projects": {
        "key": ["re_project_id"],
        "partition_month": None,
        "cols": [
            ("re_project_id", "string"),
            ("project_name", "string"),
            ("construction_project_id", "string"),
            ("city", "string"),
            ("segment", "string"),
            ("launch_date", "date"),
            ("planned_possession_date", "date"),
            ("forecast_possession_date", "date"),
            ("towers", "int"),
            ("rera_wafi_license", "string"),
            ("spv_id", "string"),                 # Phase 1
            ("land_parcel_id", "string"),         # Phase 1
        ],
    },
    "re_units": {
        "key": ["unit_id"],
        "partition_month": None,
        "cols": [
            ("unit_id", "string"),
            ("re_project_id", "string"),
            ("tower", "string"),
            ("floor", "int"),
            ("unit_type", "string"),
            ("area_sqm", "decimal(10,2)"),
            ("view", "string"),
            ("list_price_sar", "decimal(18,2)"),
            ("current_status", "string"),
        ],
    },
    "re_agents": {
        "key": ["agent_id"],
        "partition_month": None,
        "cols": [
            ("agent_id", "string"),
            ("agent_name", "string"),
            ("agent_type", "string"),
            ("team", "string"),
            ("commission_pct", "decimal(5,2)"),
            ("joining_date", "date"),
        ],
    },
    "re_customers": {
        "key": ["customer_id"],
        "partition_month": None,
        "cols": [
            ("customer_id", "string"),
            ("full_name", "string"),
            ("phone", "string"),
            ("email", "string"),
            ("national_id_masked", "string"),
            ("nationality", "string"),
            ("city", "string"),
            ("customer_type", "string"),
            ("created_date", "date"),
        ],
    },
    "re_leads": {
        "key": ["lead_id"],
        "partition_month": "created_date",
        "cols": [
            ("lead_id", "string"),
            ("created_date", "date"),
            ("re_project_id", "string"),
            ("source", "string"),
            ("agent_id", "string"),
            ("unit_type_interest", "string"),
            ("budget_band_sar", "string"),
            ("stage", "string"),
            ("furthest_stage", "string"),
            ("lost_reason", "string"),
            ("last_activity_date", "date"),
        ],
    },
    "re_site_visits": {
        "key": ["visit_id"],
        "partition_month": None,
        "cols": [
            ("visit_id", "string"),
            ("lead_id", "string"),
            ("re_project_id", "string"),
            ("agent_id", "string"),
            ("visit_date", "date"),
            ("visit_type", "string"),
            ("feedback", "string"),
        ],
    },
    "re_bookings": {
        "key": ["booking_id"],
        "partition_month": "booking_date",
        "cols": [
            ("booking_id", "string"),
            ("lead_id", "string"),
            ("customer_id", "string"),
            ("unit_id", "string"),
            ("re_project_id", "string"),
            ("agent_id", "string"),
            ("booking_date", "date"),
            ("list_price_sar", "decimal(18,2)"),
            ("discount_pct", "decimal(5,2)"),
            ("agreement_value_sar", "decimal(18,2)"),
            ("payment_plan", "string"),
            ("financing", "string"),
            ("booking_status", "string"),
            ("cancellation_date", "date"),
            ("registration_date", "date"),          # Phase 1: agreement registered
            ("transfer_tax_sar", "decimal(18,2)"),  # Phase 1: RETT (KSA) / stamp duty (India)
            ("registration_fee_sar", "decimal(18,2)"),
        ],
    },
    "re_payment_schedule": {
        "key": ["schedule_id"],
        "partition_month": "due_date",
        "cols": [
            ("schedule_id", "string"),
            ("booking_id", "string"),
            ("installment_no", "int"),
            ("milestone", "string"),
            ("due_date", "date"),
            ("due_amount_sar", "decimal(18,2)"),
            ("milestone_id", "string"),             # Phase 1: construction milestone that triggers it
        ],
    },
    "re_collections": {
        "key": ["receipt_id"],
        "partition_month": "receipt_date",
        "cols": [
            ("receipt_id", "string"),
            ("schedule_id", "string"),
            ("booking_id", "string"),
            ("receipt_date", "date"),
            ("amount_sar", "decimal(18,2)"),
            ("payment_mode", "string"),
        ],
    },
    "re_handovers": {
        "key": ["handover_id"],
        "partition_month": None,
        "cols": [
            ("handover_id", "string"),
            ("booking_id", "string"),
            ("unit_id", "string"),
            ("planned_possession_date", "date"),
            ("forecast_possession_date", "date"),
            ("actual_handover_date", "date"),
            ("snag_count", "int"),
            ("handover_status", "string"),
        ],
    },
    # ---- Phase 1: compliance, marketing, CLP demands, escrow, loans, snags, market
    "re_rera_registrations": {
        "key": ["registration_id"],
        "partition_month": None,
        "cols": [
            ("registration_id", "string"),
            ("re_project_id", "string"),
            ("regulator", "string"),
            ("registration_no", "string"),
            ("registration_date", "date"),
            ("valid_until", "date"),
            ("extension_count", "int"),
            ("escrow_pct", "decimal(5,2)"),
            ("escrow_bank", "string"),
            ("escrow_account_no", "string"),
            ("last_progress_report_date", "date"),
            ("next_progress_report_due", "date"),
            ("status", "string"),
        ],
    },
    "re_approvals": {
        "key": ["approval_id"],
        "partition_month": None,
        "cols": [
            ("approval_id", "string"),
            ("re_project_id", "string"),
            ("approval_type", "string"),
            ("authority", "string"),
            ("applied_date", "date"),
            ("granted_date", "date"),
            ("expiry_date", "date"),
            ("status", "string"),                 # Not applied / Pending / Granted
        ],
    },
    "re_campaigns": {
        "key": ["campaign_id"],
        "partition_month": None,
        "cols": [
            ("campaign_id", "string"),
            ("re_project_id", "string"),
            ("lead_source", "string"),            # same values as re_leads.source
            ("campaign_name", "string"),
            ("month", "date"),
            ("spend_sar", "decimal(18,2)"),
        ],
    },
    "re_demand_letters": {
        "key": ["demand_id"],
        "partition_month": "demand_date",
        "cols": [
            ("demand_id", "string"),
            ("schedule_id", "string"),
            ("booking_id", "string"),
            ("milestone_id", "string"),
            ("demand_date", "date"),
            ("due_date", "date"),
            ("demand_amount_sar", "decimal(18,2)"),
            ("status", "string"),
        ],
    },
    "re_escrow_transactions": {
        "key": ["escrow_txn_id"],
        "partition_month": "txn_date",
        "cols": [
            ("escrow_txn_id", "string"),
            ("re_project_id", "string"),
            ("escrow_account_no", "string"),
            ("txn_date", "date"),
            ("txn_type", "string"),               # Deposit / Withdrawal
            ("amount_sar", "decimal(18,2)"),
            ("reference_id", "string"),
            ("purpose", "string"),
        ],
    },
    "re_home_loans": {
        "key": ["loan_id"],
        "partition_month": None,
        "cols": [
            ("loan_id", "string"),
            ("booking_id", "string"),
            ("bank_name", "string"),
            ("applied_date", "date"),
            ("sanction_date", "date"),
            ("sanctioned_amount_sar", "decimal(18,2)"),
            ("disbursed_amount_sar", "decimal(18,2)"),
            ("last_disbursal_date", "date"),
            ("status", "string"),                 # Applied / Sanctioned / Disbursing / Rejected
        ],
    },
    "re_snags": {
        "key": ["snag_id"],
        "partition_month": None,
        "cols": [
            ("snag_id", "string"),
            ("handover_id", "string"),
            ("unit_id", "string"),
            ("category", "string"),
            ("severity", "string"),
            ("raised_date", "date"),
            ("closed_date", "date"),
            ("status", "string"),
        ],
    },
    "re_market_rates": {
        "key": ["city", "segment", "quarter_start"],
        "partition_month": None,
        "cols": [
            ("city", "string"),
            ("segment", "string"),
            ("quarter_start", "date"),
            ("avg_rate_sar_per_sqm", "decimal(12,2)"),
            ("new_launch_units", "int"),
            ("units_sold", "int"),
            ("unsold_inventory_units", "int"),
            ("data_provider", "string"),
        ],
    },
    # ================= 4D BIM feeds (bronze con_4d_*) =================
    # schedule.csv has no building column yet, so construction stays NULL and the key is task_code only.
    # When the export adds a "construction" column, change the key to ["construction", "task_code"].
    "con_4d_schedule": {
        "key": ["task_code"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("task_code", "string"),
            ("task_name", "string"),
            ("wbs", "string"),
            ("planned_start", "date"),
            ("planned_end", "date"),
            ("planned_cost", "decimal(18,2)"),
            ("contractor", "string"),
        ],
    },
    "con_4d_elements": {
        "key": ["construction", "as_of", "global_id"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("as_of", "date"),
            ("global_id", "string"),
            ("ifc_class", "string"),
            ("element_type", "string"),
            ("name", "string"),
            ("type_name", "string"),
            ("level", "string"),
            ("level_order", "int"),
            ("tag", "string"),
            ("task_codes", "string"),
            ("linked", "boolean"),
            ("link_source", "string"),
            ("status", "string"),
            ("status_label", "string"),
            ("status_order", "int"),
            ("percent_complete", "decimal(5,2)"),
            ("viewer_url", "string"),
        ],
    },
    "con_4d_kpi_daily": {
        "key": ["construction", "date"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("date", "date"),
            ("is_past", "boolean"),
            ("percent_complete", "decimal(5,2)"),
            ("planned_percent", "decimal(5,2)"),
            ("schedule_variance_pct", "decimal(6,2)"),
            ("tasks_total", "int"),
            ("tasks_completed", "int"),
            ("tasks_in_progress", "int"),
            ("tasks_delayed", "int"),
            ("tasks_stalled", "int"),
            ("tasks_late_start", "int"),
            ("tasks_not_started", "int"),
            ("planned_cost_total", "decimal(18,2)"),
            ("planned_value", "decimal(18,2)"),
            ("earned_value", "decimal(18,2)"),
            ("actual_cost", "decimal(18,2)"),
            ("spi", "decimal(8,3)"),
            ("cpi", "decimal(8,3)"),
        ],
    },
    "con_4d_level_status": {
        "key": ["construction", "date", "level", "status"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("date", "date"),
            ("is_past", "boolean"),
            ("level", "string"),
            ("level_order", "int"),
            ("status", "string"),
            ("status_label", "string"),
            ("status_order", "int"),
            ("element_count", "int"),
        ],
    },
    "con_4d_progress_reports": {
        "key": ["construction", "task_code", "report_date"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("task_code", "string"),
            ("task_name", "string"),
            ("contractor", "string"),
            ("report_date", "date"),
            ("percent_complete", "decimal(5,2)"),
            ("actual_start", "date"),
            ("actual_end", "date"),
            ("actual_cost", "decimal(18,2)"),
            ("remarks", "string"),
            ("reported_by", "string"),
            ("report_source_file", "string"),
            ("source_version", "int"),
            ("viewer_url", "string"),
        ],
    },
    # Task snapshot from the 4D viewer (one row per task per as_of date; history is kept)
    "con_4d_tasks": {
        "key": ["construction", "as_of", "task_code"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("construction_name", "string"),
            ("as_of", "date"),
            ("task_code", "string"),
            ("task_name", "string"),
            ("wbs", "string"),
            ("contractor", "string"),
            ("planned_start", "date"),
            ("planned_end", "date"),
            ("baseline_start", "date"),
            ("baseline_end", "date"),
            ("planned_duration_days", "int"),
            ("planned_cost", "decimal(18,2)"),
            ("in_current_schedule", "boolean"),
            ("element_count", "int"),
            ("status", "string"),
            ("status_label", "string"),
            ("status_order", "int"),
            ("status_text", "string"),
            ("percent_complete", "decimal(5,2)"),
            ("planned_percent", "decimal(5,2)"),
            ("schedule_gap_pct", "decimal(6,2)"),
            ("actual_start", "date"),
            ("actual_end", "date"),
            ("actual_cost", "decimal(18,2)"),
            ("earned_value", "decimal(18,2)"),
            ("cost_variance", "decimal(18,2)"),
            ("days_finish_variance", "int"),
            ("days_overdue", "int"),
            ("days_stalled", "int"),
            ("days_late_start", "int"),
            ("days_to_start", "int"),
            ("days_left", "int"),
            ("last_report_date", "date"),
            ("last_remarks", "string"),
            ("needs_attention", "boolean"),
            ("viewer_url", "string"),
        ],
    },
    # Task status for every day. Rows after the last real day (is_past = no) are projections
    # that assume no further progress, so dashboards must filter on is_past.
    "con_4d_task_status_daily": {
        "key": ["construction", "date", "task_code"],
        "partition_month": None,
        "cols": [
            ("construction", "string"),
            ("date", "date"),
            ("is_past", "boolean"),
            ("task_code", "string"),
            ("task_name", "string"),
            ("contractor", "string"),
            ("status", "string"),
            ("status_label", "string"),
            ("status_order", "int"),
            ("percent_complete", "decimal(5,2)"),
            ("planned_percent", "decimal(5,2)"),
            ("schedule_gap_pct", "decimal(6,2)"),
            ("actual_cost", "decimal(18,2)"),
            ("days_overdue", "int"),
            ("days_stalled", "int"),
            ("viewer_url", "string"),
        ],
    },
    # ================= DUMMY feeds (every row has data_origin) =================
    "fin_cash_position": {
        "key": ["month"],
        "partition_month": None,
        "cols": [
            ("month", "date"),
            ("opening_cash_sar", "decimal(18,2)"),
            ("net_cash_flow_sar", "decimal(18,2)"),
            ("debt_drawdown_sar", "decimal(18,2)"),
            ("debt_repayment_sar", "decimal(18,2)"),
            ("equity_injection_sar", "decimal(18,2)"),
            ("closing_cash_sar", "decimal(18,2)"),
            ("minimum_cash_required_sar", "decimal(18,2)"),
            ("avg_monthly_outflow_3m_sar", "decimal(18,2)"),
            ("debt_balance_sar", "decimal(18,2)"),
            ("data_origin", "string"),
        ],
    },
    "fin_debt_facilities": {
        "key": ["facility_id"],
        "partition_month": None,
        "cols": [
            ("facility_id", "string"),
            ("facility_name", "string"),
            ("lender", "string"),
            ("facility_type", "string"),
            ("limit_sar", "decimal(18,2)"),
            ("drawn_sar", "decimal(18,2)"),
            ("interest_rate_pct", "decimal(5,2)"),
            ("maturity_date", "date"),
            ("as_of_date", "date"),
            ("data_origin", "string"),
        ],
    },
    "fin_capex_monthly": {
        "key": ["month", "category"],
        "partition_month": None,
        "cols": [
            ("month", "date"),
            ("category", "string"),
            ("budget_sar", "decimal(18,2)"),
            ("actual_sar", "decimal(18,2)"),
            ("data_origin", "string"),
        ],
    },
    "fin_valuation_inputs": {
        "key": ["month"],
        "partition_month": None,
        "cols": [
            ("month", "date"),
            ("ev_ebitda_multiple", "decimal(6,2)"),
            ("wacc_pct", "decimal(5,2)"),
            ("cost_of_equity_pct", "decimal(5,2)"),
            ("pre_tax_cost_of_debt_pct", "decimal(5,2)"),
            ("tax_rate_pct", "decimal(5,2)"),
            ("data_origin", "string"),
        ],
    },
    "fin_acquisitions": {
        "key": ["acquisition_id"],
        "partition_month": None,
        "cols": [
            ("acquisition_id", "string"),
            ("name", "string"),
            ("acquisition_type", "string"),
            ("city", "string"),
            ("closed_date", "date"),
            ("status", "string"),
            ("price_sar", "decimal(18,2)"),
            ("irr_at_close_pct", "decimal(5,2)"),
            ("current_irr_pct", "decimal(5,2)"),
            ("revenue_fy_sar", "decimal(18,2)"),
            ("ebitda_fy_sar", "decimal(18,2)"),
            ("data_origin", "string"),
        ],
    },
    "corp_fy_targets": {
        "key": ["fy", "kpi_code"],
        "partition_month": None,
        "cols": [
            ("fy", "int"),
            ("kpi_code", "string"),
            ("kpi_name", "string"),
            ("category", "string"),
            ("unit", "string"),
            ("fy_target", "decimal(18,2)"),
            ("ytd_actual", "decimal(18,2)"),
            ("fy_outlook", "decimal(18,2)"),
            ("fy_plus2_target", "decimal(18,2)"),
            ("as_of_date", "date"),
            ("data_origin", "string"),
        ],
    },
    "corp_strategic_initiatives": {
        "key": ["initiative_id"],
        "partition_month": None,
        "cols": [
            ("initiative_id", "string"),
            ("initiative_name", "string"),
            ("category", "string"),
            ("owner", "string"),
            ("start_date", "date"),
            ("end_date", "date"),
            ("percent_done", "decimal(5,2)"),
            ("time_elapsed_pct", "decimal(5,2)"),
            ("budget_sar", "decimal(18,2)"),
            ("spent_sar", "decimal(18,2)"),
            ("status", "string"),
            ("as_of_date", "date"),
            ("data_origin", "string"),
        ],
    },
    "corp_market_expansion": {
        "key": ["city"],
        "partition_month": None,
        "cols": [
            ("city", "string"),
            ("expansion_status", "string"),
            ("priority", "string"),
            ("projects", "int"),
            ("existing_budget_sar", "decimal(18,2)"),
            ("first_launch_date", "date"),
            ("planned_gdv_sar", "decimal(18,2)"),
            ("capex_committed_sar", "decimal(18,2)"),
            ("data_origin", "string"),
        ],
    },
    "corp_risk_indicators": {
        "key": ["indicator_id"],
        "partition_month": None,
        "cols": [
            ("indicator_id", "string"),
            ("indicator_name", "string"),
            ("category", "string"),
            ("unit", "string"),
            ("direction", "string"),
            ("amber_threshold", "decimal(10,3)"),
            ("red_threshold", "decimal(10,3)"),
            ("formula_note", "string"),
            ("source_available", "string"),
            ("data_origin", "string"),
        ],
    },
    "re_service_tickets": {
        "key": ["ticket_id"],
        "partition_month": None,
        "cols": [
            ("ticket_id", "string"),
            ("booking_id", "string"),
            ("customer_id", "string"),
            ("unit_id", "string"),
            ("re_project_id", "string"),
            ("category", "string"),
            ("priority", "string"),
            ("channel", "string"),
            ("status", "string"),
            ("opened_date", "date"),
            ("closed_date", "date"),
            ("resolution_days", "int"),
            ("csat_score", "int"),
            ("data_origin", "string"),
        ],
    },
}
# Columns (besides the key) that must not be NULL
REQUIRED = {
    "re_leads": ["created_date"],
    "re_bookings": ["booking_date", "agreement_value_sar"],
    "re_payment_schedule": ["due_date", "due_amount_sar"],
    "re_collections": ["receipt_date", "amount_sar"],
    "con_cost_transactions": ["txn_date", "amount_sar"],
    # Phase 1
    "re_land_parcels": ["area_sqm"],
    "re_rera_registrations": ["re_project_id", "valid_until"],
    "re_approvals": ["re_project_id", "approval_type", "status"],
    "re_campaigns": ["month", "spend_sar"],
    "re_demand_letters": ["demand_date", "demand_amount_sar"],
    "re_escrow_transactions": ["txn_date", "txn_type", "amount_sar"],
    "re_home_loans": ["booking_id", "applied_date", "status"],
    "re_snags": ["raised_date"],
    "re_market_rates": ["avg_rate_sar_per_sqm"],
    # 4D and dummy feeds
    "con_4d_progress_reports": ["percent_complete"],
    "fin_cash_position": ["closing_cash_sar"],
    "re_service_tickets": ["opened_date"],
}

# Foreign keys: child column -> (parent table, parent column). NULLs are allowed.
FK = {
    "con_activities": {"project_id": ("con_projects", "project_id")},
    "con_milestones": {"project_id": ("con_projects", "project_id")},
    "con_progress_monthly": {"project_id": ("con_projects", "project_id")},
    "con_budget_lines": {"project_id": ("con_projects", "project_id")},
    "con_cost_transactions": {"project_id": ("con_projects", "project_id"),
                              "vendor_id": ("con_vendors", "vendor_id")},
    "con_progress_billing": {"project_id": ("con_projects", "project_id")},
    "con_change_orders": {"project_id": ("con_projects", "project_id")},
    "con_labor_timesheets": {"project_id": ("con_projects", "project_id")},
    "con_safety_incidents": {"project_id": ("con_projects", "project_id")},
    "con_equipment": {"project_id": ("con_projects", "project_id")},
    "con_equipment_usage": {"equipment_id": ("con_equipment", "equipment_id"),
                            "project_id": ("con_projects", "project_id")},
    "con_material_deliveries": {"project_id": ("con_projects", "project_id"),
                                "vendor_id": ("con_vendors", "vendor_id")},
    "con_rfis": {"project_id": ("con_projects", "project_id")},
    "con_quality_inspections": {"project_id": ("con_projects", "project_id")},
    "re_legal_entities": {"parent_entity_id": ("re_legal_entities", "entity_id")},
    "re_land_parcels": {"spv_id": ("re_legal_entities", "entity_id")},
    "re_projects": {"construction_project_id": ("con_projects", "project_id"),
                    "spv_id": ("re_legal_entities", "entity_id"),
                    "land_parcel_id": ("re_land_parcels", "land_parcel_id")},
    "re_units": {"re_project_id": ("re_projects", "re_project_id")},
    "re_leads": {"re_project_id": ("re_projects", "re_project_id"),
                 "agent_id": ("re_agents", "agent_id")},
    "re_site_visits": {"lead_id": ("re_leads", "lead_id"),
                       "re_project_id": ("re_projects", "re_project_id"),
                       "agent_id": ("re_agents", "agent_id")},
    "re_bookings": {"lead_id": ("re_leads", "lead_id"),
                    "customer_id": ("re_customers", "customer_id"),
                    "unit_id": ("re_units", "unit_id"),
                    "re_project_id": ("re_projects", "re_project_id"),
                    "agent_id": ("re_agents", "agent_id")},
    "re_payment_schedule": {"booking_id": ("re_bookings", "booking_id"),
                            "milestone_id": ("con_milestones", "milestone_id")},
    "re_collections": {"schedule_id": ("re_payment_schedule", "schedule_id"),
                       "booking_id": ("re_bookings", "booking_id")},
    "re_handovers": {"booking_id": ("re_bookings", "booking_id"),
                     "unit_id": ("re_units", "unit_id")},
    # Phase 1
    "re_rera_registrations": {"re_project_id": ("re_projects", "re_project_id")},
    "re_approvals": {"re_project_id": ("re_projects", "re_project_id")},
    "re_campaigns": {"re_project_id": ("re_projects", "re_project_id")},
    "re_demand_letters": {"schedule_id": ("re_payment_schedule", "schedule_id"),
                          "booking_id": ("re_bookings", "booking_id"),
                          "milestone_id": ("con_milestones", "milestone_id")},
    "re_escrow_transactions": {"re_project_id": ("re_projects", "re_project_id")},
    "re_home_loans": {"booking_id": ("re_bookings", "booking_id")},
    "re_snags": {"handover_id": ("re_handovers", "handover_id"),
                 "unit_id": ("re_units", "unit_id")},
    "re_service_tickets": {"booking_id": ("re_bookings", "booking_id"),
                           "unit_id": ("re_units", "unit_id"),
                           "re_project_id": ("re_projects", "re_project_id")},
}


# ---------------------------------------------------------------- helpers
def table_exists(name: str) -> bool:
    try:
        spark.table(name)
        return True
    except Exception:
        return False


def clean_text(c):
    """trim, and turn '' into NULL"""
    t = F.trim(c)
    return F.when(t == "", F.lit(None)).otherwise(t)


def to_type(c, typ: str):
    if typ == "string":
        return c
    if typ == "date":
        return F.coalesce(F.to_date(c, "yyyy-MM-dd"), F.to_date(c, "dd/MM/yyyy"), F.to_date(c, "d/M/yyyy"))
    if typ == "boolean":
        return F.lower(c).cast("boolean")
    return c.cast(typ)                      # int, decimal(p,s)


def typed_with_reasons(table: str, bronze: DataFrame) -> DataFrame:
    """Typed columns + _reason (why the row is rejected, '' if fine) + _raw (original values)."""
    spec = SPEC[table]
    present = set(bronze.columns)
    selects, reasons = [], []
    must_have = spec["key"] + REQUIRED.get(table, [])
    for name, typ in spec["cols"]:
        raw = F.col(name) if name in present else F.lit(None).cast("string")
        txt = clean_text(raw)
        if table == "re_leads" and name == "source":
            txt = F.initcap(F.lower(txt))   # 'WEBSITE ' -> 'Website'
        val = to_type(txt, typ)
        selects.append(val.alias(name))
        if typ != "string":
            reasons.append(F.when(txt.isNotNull() & val.isNull(), F.lit(f"bad {typ} in {name}")))
        if name in must_have:
            reasons.append(F.when(val.isNull(), F.lit(f"missing {name}")))
    raw_cols = [c for c in bronze.columns if c not in META + ["ingest_date"]]
    return bronze.select(
        *selects, *META,
        F.concat_ws("; ", *reasons).alias("_reason"),
        F.to_json(F.struct(*raw_cols)).alias("_raw"),
    )


def check_foreign_keys(table: str, df: DataFrame) -> DataFrame:
    for col, (parent, pcol) in FK.get(table, {}).items():
        parent_name = f"{SILVER}.{parent}"
        if not table_exists(parent_name):
            print(f"[silver.{table}] WARNING: {parent_name} missing, {col} not checked")
            continue
        keys = spark.table(parent_name).select(F.col(pcol).alias("_fk")).distinct()
        df = (df.join(F.broadcast(keys), df[col] == keys["_fk"], "left")
                .withColumn("_reason", F.concat_ws("; ",
                    F.when(F.col("_reason") != "", F.col("_reason")),
                    F.when(F.col(col).isNotNull() & F.col("_fk").isNull(),
                           F.concat(F.lit(f"unknown {col} "), F.col(col)))))
                .drop("_fk"))
    return df


def keep_latest(df: DataFrame, key: list) -> DataFrame:
    """De-duplicate: keep only the most recently ingested row per key."""
    newest_first = Window.partitionBy(*key).orderBy(F.col("ingestion_timestamp").desc(),
                                                    F.col("source_file").desc())
    return (df.withColumn("_rn", F.row_number().over(newest_first))
              .filter(F.col("_rn") == 1).drop("_rn"))


def add_derived(table: str, df: DataFrame) -> DataFrame:
    """Columns that depend on AS_OF_DATE, so Gold never needs current_date."""
    if table == "con_progress_billing":
        unpaid = F.coalesce(F.col("paid_amount_sar"), F.lit(0)) == 0
        df = df.withColumn("days_overdue",
                           F.when(unpaid, F.greatest(F.datediff(AS_OF, F.col("due_date")), F.lit(0)))
                            .otherwise(F.lit(0)))
    elif table == "re_payment_schedule":
        df = (df.withColumn("is_due", F.col("due_date") <= AS_OF)
                .withColumn("days_past_due",
                            F.when(F.col("is_due"), F.datediff(AS_OF, F.col("due_date"))).otherwise(F.lit(0))))
    elif table == "re_handovers":
        df = df.withColumn("days_to_possession", F.datediff(F.col("forecast_possession_date"), AS_OF))
    # ---- Phase 1
    elif table == "re_rera_registrations":
        df = (df.withColumn("days_to_expiry", F.datediff(F.col("valid_until"), AS_OF))
                .withColumn("days_to_progress_report", F.datediff(F.col("next_progress_report_due"), AS_OF)))
    elif table == "re_approvals":
        df = (df.withColumn("days_to_expiry", F.datediff(F.col("expiry_date"), AS_OF))
                .withColumn("days_pending",
                            F.when(F.col("status") == "Pending", F.datediff(AS_OF, F.col("applied_date")))))
    elif table == "re_demand_letters":
        df = (df.withColumn("is_due", F.col("due_date") <= AS_OF)
                .withColumn("days_past_due",
                            F.when(F.col("is_due"), F.datediff(AS_OF, F.col("due_date"))).otherwise(F.lit(0))))
    elif table == "re_home_loans":
        df = df.withColumn("days_since_applied", F.datediff(AS_OF, F.col("applied_date")))
    elif table == "re_snags":
        df = df.withColumn("days_open",
                           F.datediff(F.coalesce(F.col("closed_date"), AS_OF), F.col("raised_date")))
    return df


def add_new_columns(table: str, df: DataFrame) -> None:
    """Schema evolution: if the spec gained columns (e.g. Phase 1 spv_id), add them to the
    existing Silver table first, so MERGE ... UPDATE SET * has a target for every column."""
    existing = {f.name for f in spark.table(table).schema.fields}
    missing = [f for f in df.schema.fields if f.name not in existing]
    if missing:
        cols = ", ".join(f"{f.name} {f.dataType.simpleString()}" for f in missing)
        spark.sql(f"ALTER TABLE {table} ADD COLUMNS ({cols})")
        print(f"[{table}] added columns: {cols}")


def upsert(df: DataFrame, table: str, key: list, partition_month) -> None:
    """Create the table the first time; afterwards MERGE only new or changed rows."""
    if not table_exists(table):
        writer = df.coalesce(1).writeTo(table).using("iceberg")
        if partition_month:
            writer = writer.partitionedBy(F.months(partition_month))
        writer.create()
        print(f"[{table}] created with {spark.table(table).count()} rows")
        return

    add_new_columns(table, df)
    current = spark.table(table)
    same_row = reduce(lambda a, b: a & b, [df[c].eqNullSafe(current[c]) for c in df.columns])
    changes = df.join(current, same_row, how="left_anti")       # new OR changed rows
    n = changes.count()
    print(f"[{table}] new or changed rows: {n}")
    if n == 0:
        return
    changes.createOrReplaceTempView("changes")
    on = " AND ".join(f"t.{k} = s.{k}" for k in key)
    spark.sql(f"""
        MERGE INTO {table} AS t
        USING changes AS s
        ON {on}
        WHEN MATCHED THEN UPDATE SET *
        WHEN NOT MATCHED THEN INSERT *
    """)
    print(f"[{table}] upsert done, total rows {spark.table(table).count()}")


def write_rejects(table: str, rejects: DataFrame) -> int:
    rows = rejects.select(
        F.lit(table).alias("table_name"),
        F.col("_reason").alias("reject_reason"),
        F.col("_raw").alias("record"),
        "source_file", "ingestion_timestamp",
        F.current_timestamp().alias("rejected_at"),
    )
    if table_exists(REJECTS):
        spark.sql(f"DELETE FROM {REJECTS} WHERE table_name = '{table}'")   # keep only the current picture
    n = rows.count()
    if n == 0:
        return 0
    if table_exists(REJECTS):
        rows.coalesce(1).writeTo(REJECTS).append()
    else:
        rows.coalesce(1).writeTo(REJECTS).using("iceberg").create()
    return n


def process(table: str) -> None:
    spec = SPEC[table]
    bronze_name = f"{BRONZE}.{table}"
    if not table_exists(bronze_name):
        print(f"[silver.{table}] no Bronze table - skipped")
        return
    df = typed_with_reasons(table, spark.table(bronze_name))
    df = check_foreign_keys(table, df).cache()
    good = df.filter(F.col("_reason") == "")
    bad = df.filter(F.col("_reason") != "")

    good = keep_latest(good, spec["key"]).drop("_reason", "_raw")
    good = add_derived(table, good)
    upsert(good, f"{SILVER}.{table}", spec["key"], spec["partition_month"])
    n_bad = write_rejects(table, bad)
    if n_bad:
        print(f"[silver.{table}] rejected rows: {n_bad} (see {REJECTS})")
    df.unpersist()


# ---------------------------------------------------------------- run
failed = []
for table in SPEC:                      # dict order = parents first
    try:
        process(table)
    except Exception as err:            # keep going; fail the job at the end
        print(f"[silver.{table}] FAILED: {err}")
        failed.append(table)

# Units sold = units with an ACTIVE booking: keep re_units.current_status in sync
if table_exists(f"{SILVER}.re_units") and table_exists(f"{SILVER}.re_bookings"):
    active = f"SELECT unit_id FROM {SILVER}.re_bookings WHERE booking_status = 'Active'"
    spark.sql(f"UPDATE {SILVER}.re_units SET current_status = 'Booked' "
              f"WHERE current_status <> 'Booked' AND unit_id IN ({active})")
    spark.sql(f"UPDATE {SILVER}.re_units SET current_status = 'Available' "
              f"WHERE current_status = 'Booked' AND unit_id NOT IN ({active})")
    print("[silver.re_units] current_status synced with active bookings")

print(f"Silver done. failed: {failed or 'none'}")
if failed:
    raise RuntimeError(f"Silver failed for: {failed}")
job.commit()
