# Adding the 4D BIM feeds and the dummy executive feeds to your Glue pipeline

Status: applied. The patched bronze, silver and gold jobs run in AWS and the counts below were verified (December 2026).
Still to do: create `con_4d_progress_history` (one cell in `gold_new_views.py`) and redeploy `re-03-gold.py`.

Settings: the three jobs no longer hard-code the account, region or buckets. Optional job parameters `--ACCOUNT_ID`
(default: the job's account via STS), `--REGION` (default: the job's region), `--TABLE_BUCKET` (default `re-lakehouse-ot`),
`--RAW_BUCKET` (default `re-lakehouse-raw-ot`); silver also takes `--AS_OF_DATE`. Each job logs the values it used.

Orchestration: EventBridge `re-raw-upload-rule` -> Step Functions `re-lakehouse-pipeline` (bronze -> silver -> gold).
The QuickSight refresh steps were removed on 2026-12-14 (the website replaces QuickSight); definition in `stepfunctions/`.
Project P16 (the 4D model's building) was appended through `4d-project/raw/construction/*/*_p16.csv`.

## What changes, and why this way

Your pipeline is three Glue jobs. Each has a fixed list of tables, so each needs a small edit:

| Job | What it does for new tables | Change (compare with `_original/`) |
|---|---|---|
| `re-01-bronze` | Reads `raw/<domain>/<topic>/*.csv`, keeps every version, adds `source_file`, `ingestion_timestamp` | Adds 7 `4d_*` topics, `service_tickets`, two new domains (`finance`, `corporate`) and a prefix map. Renames a CSV column called `source_file` (the progress report file has one) so it cannot clash with the metadata column. |
| `re-02-silver` | Types, validates, de-duplicates, MERGEs | Adds 17 entries to `SPEC` (36 to 53 tables), 3 to `REQUIRED`, 1 to `FK`. Validated statically: every key, required column and foreign key points at a real column or table. |
| `re-03-gold` | Refreshes materialized views | Adds 16 view names to `VIEWS`. The views themselves are created once from `gold_new_views.py`. |

Files in `pipeline/glue/`: `re-01-bronze.py`, `re-02-silver.py`, `re-03-gold.py` (the versions now running in Glue),
`_original/` (the scripts before this change, for rollback), `gold_new_views.py` (the 16 `CREATE MATERIALIZED VIEW` statements).

Tables created (bronze and silver have the same names):

- 4D: `con_4d_schedule`, `con_4d_elements`, `con_4d_kpi_daily`, `con_4d_level_status`, `con_4d_progress_reports`, `con_4d_tasks`, `con_4d_task_status_daily`
- Dummy finance: `fin_cash_position`, `fin_debt_facilities`, `fin_capex_monthly`, `fin_valuation_inputs`, `fin_acquisitions`
- Dummy corporate: `corp_fy_targets`, `corp_strategic_initiatives`, `corp_market_expansion`, `corp_risk_indicators`
- Dummy customer service: `re_service_tickets`
- Gold (16 views): `con_4d_progress_kpi`, `con_4d_task_status`, `con_4d_task_status_daily`, `con_4d_level_progress`, `con_4d_element_status`, `con_4d_progress_history`,
  `fin_cash_position_monthly`, `fin_debt_facilities`, `fin_capex_monthly`, `fin_valuation_kpi`, `fin_acquisitions`,
  `corp_fy_targets`, `corp_strategic_initiatives`, `corp_market_expansion`, `risk_indicator_definitions`, `re_customer_service_summary`

## Steps

Do the 4D feeds first (real data). Add the dummy feeds after that works.

**1. Upload the 4D files.** Use your own copies of the seven CSVs:
```
$B = "re-lakehouse-raw-ot"
aws s3 cp schedule.csv           s3://$B/raw/construction/4d_schedule/4d_schedule.csv
aws s3 cp elements.csv           s3://$B/raw/construction/4d_elements/4d_elements.csv
aws s3 cp kpi-daily.csv          s3://$B/raw/construction/4d_kpi_daily/4d_kpi_daily.csv
aws s3 cp level-status-daily.csv s3://$B/raw/construction/4d_level_status/4d_level_status.csv
aws s3 cp progress-reports.csv   s3://$B/raw/construction/4d_progress_reports/4d_progress_reports.csv
aws s3 cp tasks.csv              s3://$B/raw/construction/4d_tasks/4d_tasks.csv
aws s3 cp task_status_daily.csv  s3://$B/raw/construction/4d_task_status_daily/4d_task_status_daily.csv
```
If you already uploaded the last two as `tasks/` and `task_status_daily/`, move them (the bronze topic list uses the `4d_` names):
```
aws s3 mv s3://$B/raw/construction/tasks/tasks.csv s3://$B/raw/construction/4d_tasks/4d_tasks.csv
aws s3 mv s3://$B/raw/construction/task_status_daily/task_status_daily.csv s3://$B/raw/construction/4d_task_status_daily/4d_task_status_daily.csv
```

**2. Back up, then replace the two scripts.** The scripts live in `s3://aws-glue-assets-904188855316-ap-south-1/scripts/`.
```
$A = "aws-glue-assets-904188855316-ap-south-1"
aws s3 cp s3://$A/scripts/re-01-bronze.py s3://$A/scripts/backup/re-01-bronze.py
aws s3 cp s3://$A/scripts/re-02-silver.py s3://$A/scripts/backup/re-02-silver.py
aws s3 cp pipeline/glue/re-01-bronze.py   s3://$A/scripts/re-01-bronze.py
aws s3 cp pipeline/glue/re-02-silver.py   s3://$A/scripts/re-02-silver.py
```
(Or paste the files into the Script tab of each job in Glue Studio.) Compare with `_original/` first.
Do the same for `re-03-gold.py` in step 6, not now.

**3. Run `re-01-bronze`.** In the log, look for lines like `[bronze.con_4d_kpi_daily] new rows to ingest: 215`.
Expected: schedule 16, kpi_daily 215, progress_reports 16, tasks 16, task_status_daily 3,440. For elements and level_status compare with the file line count
minus the header. A topic with no folder is skipped (that is how the dummy topics behave until you upload them).

**4. Run `re-02-silver`.** Then check, in Athena (`s3tablescatalog/re-lakehouse-ot`):
```
SELECT count(*) FROM "silver"."con_4d_kpi_daily";                 -- 215
SELECT table_name, count(*) FROM "silver"."dq_rejects" WHERE table_name LIKE 'con_4d%' GROUP BY 1;   -- ideally empty
```
Anything in `dq_rejects` shows the reason (bad date, missing key). Fix the CSV and re-upload, then run both jobs again.

**5. Create the 4D gold views (once).** In your Glue notebook (same setup as `Gold-table.ipynb`), run the first six cells of
`pipeline/glue/gold_new_views.py` (the "4D BIM" block), one at a time.

**6. Add the view names to `re-03-gold`** (replace the script with `pipeline/glue/re-03-gold.py`, after backing it up) and run it.
Check:
```
SELECT kpi_date, actual_percent, planned_percent, spi, cpi FROM "gold"."con_4d_progress_kpi" WHERE kpi_date = DATE '2026-11-18';
-- 40.80, 46.70, 0.920, 0.990
SELECT task_code, status_label, percent_complete, days_finish_variance, days_overdue, days_stalled, needs_attention FROM "gold"."con_4d_task_status" ORDER BY task_code;
-- T-FDN-WAL days_finish_variance 3, T-L1-STR Delayed days_overdue 5 needs_attention yes,
-- T-L1-DRW Stalled days_stalled 12, T-L1-WAL Completed days_finish_variance -2
```

**7. Dummy feeds.** Upload, then repeat steps 3, 4, 5 (the second block of `gold_new_views.py`) and 6:
```
aws s3 sync pipeline/dummy-data/raw s3://re-lakehouse-raw-ot/raw --exclude "*" --include "*/*/*.csv" --dryrun
```
Remove `--dryrun` when the list shows only the ten new topic folders. Checks after gold:
```
SELECT month, closing_cash_sar, minimum_cash_required_sar, net_debt_sar FROM "gold"."fin_cash_position_monthly" ORDER BY month DESC LIMIT 1;
-- about 102.1M closing, 94.5M minimum, 323.0M net debt
SELECT net_debt_to_ebitda FROM "gold"."fin_valuation_kpi" ORDER BY month DESC LIMIT 1;   -- about 1.30
SELECT status, count(*) FROM "gold"."corp_strategic_initiatives" GROUP BY 1;
```

## Things to know before you run it

- **Materialized view limits.** I could not test the view definitions. The 4D task view uses a scalar subquery on `MAX(as_of)`.
  `fin_valuation_kpi` reads two other gold views. If Spark rejects one, send me the exact error. The usual fix is a small rewrite
  or building that view on the silver tables.
- **Projections.** `kpi_daily` and `task_status_daily` rows with `is_past = no` assume no further progress. Filter on `is_past` in dashboards.
- **`tasks` vs `schedule` / `progress_reports`.** `con_4d_task_status` now reads `tasks` (it already holds status, delays and last remark). `schedule` and `progress_reports` stay in silver as history.
- **One building.** `schedule.csv` has no building column, so `con_4d_schedule` has `construction` NULL and is keyed on `task_code`.
  `tasks.csv` carries `construction` and `construction_name`, so the gold task views use those.
- **No project link yet.** The 4D views have no `project_id`. Decide whether `construction1` belongs to P01 to P15, then add a small mapping table.
- **Dummy rows.** Every dummy table keeps `data_origin`. Bronze keeps every upload version, and silver keeps the newest row per key,
  so replacing a dummy file with a real export later needs no code change (same columns, same folder).
- **Lake Formation.** If your job role has table-level grants and not namespace-level, new tables need a grant.
  Your existing bronze job already creates tables, so this is likely fine.
- **dq_rejects.** It is replaced per table on each run. Look at it after the first silver run before building dashboards on the data.

