# 4D BIM in Amazon QuickSight – end-to-end integration guide

| | |
|---|---|
| Goal | A QuickSight dashboard with project KPIs, charts, schedule and delayed activities, **plus the interactive 4D viewer embedded in the same dashboard** |
| 4D site | https://4d-bim.netlify.app (static demo, see `demo/README.md`) |
| Data | CSV datasets in `quicksight/datasets/` (sample construction "Duplex Residence - Block A", data as of 18 Nov 2026) |
| Related | `docs/PROJECT_WORKFLOW.md` §8 (target production integration), `docs/AWS_SETUP_GUIDE.md` §12–14 |

QuickSight menu names below follow the current console (the product is now called **Amazon Quick Sight**, part of Amazon Quick). If a label differs slightly in your console, the steps are the same.

---

## 1. How it fits together

```mermaid
flowchart LR
  subgraph Source["Our system"]
    BE[Backend status engine] --> SNAP[demo snapshot<br/>demo/web/public/demo-data]
    SNAP --> SITE[4D site on Netlify]
    SNAP --> CSV[quicksight/datasets/*.csv]
  end
  subgraph QS["Amazon QuickSight"]
    DS[(6 datasets in SPICE)] --> AN[Analysis → Dashboard]
    P[Parameters pDate, pTask] --> CV
    AN --> CV[Custom visual content<br/>iframe of the 4D site]
    AN -->|click a task row:<br/>navigation action sets pTask| P
  end
  CSV -->|upload or S3 manifest| DS
  SITE -->|https URL with ?task=&lt;&lt;$pTask&gt;&gt;&date=&lt;&lt;$pDate&gt;&gt;| CV
```

- **Charts and KPIs** come from the CSV datasets (QuickSight's own visuals).
- **The 3D model** is the Netlify site shown inside a *Custom visual content* visual (an iframe).
- **The link between them** is two QuickSight parameters: `pTask` (selected task) and `pDate` (as-of date). Clicking a task in a QuickSight table sets `pTask`; the custom visual's URL contains `<<$pTask>>` and `<<$pDate>>`, so the 4D viewer reloads showing that task on that date.

Both the CSVs and the site come from the same snapshot, so the numbers in QuickSight and in the 3D viewer are identical.

---

## 2. Folder contents

```
quicksight/
  QUICKSIGHT_INTEGRATION_GUIDE.md   this guide
  scripts/build_datasets.py         builds the CSVs from the demo snapshot
  datasets/
    tasks.csv                       16 rows    one row per task, status as of the snapshot date
    task_status_daily.csv           3,440 rows every task on every day (trends, replay)
    kpi_daily.csv                   215 rows   project KPIs per day (S-curve, SPI/CPI)
    level_status_daily.csv          1,910 rows elements per floor and status per day
    elements.csv                    215 rows   every 3D element with its task link and status
    progress_reports.csv            16 rows    raw progress history (who, when, which file)
```

Each CSV is self-contained (task names and contractors are repeated where needed), so **no joins** are required in QuickSight.

Regenerate after a new snapshot (no Docker needed, it reads `demo/web/public/demo-data`):

```powershell
python quicksight\scripts\build_datasets.py --site https://4d-bim.netlify.app
```

---

## 3. Dataset reference

Conventions: dates are `YYYY-MM-DD`; `date_text` is the same date as **text** (used for parameters and URLs); `is_past = yes` means on or before the snapshot date (after it only the plan is known, actual values are empty); `status_order` sorts statuses (1 Completed … 7 No schedule link); `viewer_url` opens the 4D site at that task/element and date.

### 3.1 `tasks.csv` – current status per task

| Column | Meaning |
|---|---|
| `task_code`, `task_name`, `wbs`, `contractor` | From the schedule |
| `planned_start`, `planned_end`, `planned_duration_days` | Current plan |
| `baseline_start`, `baseline_end` | First plan (kept when the plan changes) |
| `planned_cost`, `actual_cost`, `earned_value`, `cost_variance` | Cost (earned = planned cost × % complete) |
| `status`, `status_label`, `status_order`, `status_text` | e.g. `delayed`, "Delayed", 3, "Delayed by 5 days, 60% complete…" |
| `percent_complete`, `planned_percent`, `schedule_gap_pct` | Actual %, planned % for the date, difference |
| `actual_start`, `actual_end`, `last_report_date`, `last_remarks` | From progress |
| `days_overdue`, `days_stalled`, `days_late_start`, `days_finish_variance`, `days_to_start`, `days_left` | Delay measures (empty when not applicable) |
| `needs_attention` | `yes` for delayed / stalled / late start |
| `element_count` | 3D elements linked to the task |
| `viewer_url` | Deep link into the 4D site |

### 3.2 `task_status_daily.csv` – task × day

`date`, `date_text`, `task_code`, `task_name`, `contractor`, `status`, `status_label`, `status_order`, `percent_complete`, `planned_percent`, `schedule_gap_pct`, `actual_cost`, `days_overdue`, `days_stalled`, `is_past`, `viewer_url`.

### 3.3 `kpi_daily.csv` – project × day

`date`, `date_text`, `is_past`, `percent_complete`, `planned_percent`, `schedule_variance_pct`, `tasks_total`, `tasks_completed`, `tasks_in_progress`, `tasks_delayed`, `tasks_stalled`, `tasks_late_start`, `tasks_not_started`, `planned_cost_total`, `planned_value`, `earned_value`, `actual_cost`, `spi`, `cpi`.

### 3.4 `level_status_daily.csv` – floor × status × day

`date`, `date_text`, `is_past`, `level`, `level_order` (1 = lowest floor), `status`, `status_label`, `status_order`, `element_count`.

### 3.5 `elements.csv` – 3D element

`global_id`, `ifc_class`, `element_type` (e.g. WallStandardCase), `name`, `type_name`, `level`, `level_order`, `tag`, `task_codes`, `linked` (yes/no), `link_source`, `status`, `status_label`, `status_order`, `percent_complete`, `viewer_url`.

### 3.6 `progress_reports.csv` – progress history

`task_code`, `task_name`, `contractor`, `report_date`, `percent_complete`, `actual_start`, `actual_end`, `actual_cost`, `remarks`, `reported_by`, `source_file`, `source_version`, `viewer_url`.

### 3.7 Check values (snapshot 18 Nov 2026)

Use these to confirm the import worked:

| Check | Expected |
|---|---|
| `kpi_daily` on 2026-11-18: `percent_complete` / `planned_percent` | 40.8 / 46.7 |
| `kpi_daily` on 2026-10-06: `percent_complete` | 16.6 |
| `tasks`: count by `status` | completed 5, in progress 2, delayed 1, stalled 1, not started 7 |
| `tasks`: `needs_attention = yes` | T-L1-STR (delayed 5 days), T-L1-DRW (stalled 12 days) |
| `elements`: count by `status` | completed 45, in progress 14, delayed 10, stalled 10, not started 75, no link 61 |
| SPI / CPI on 2026-11-18 | 0.92 / 0.99 |

---

## 4. Step 1 – QuickSight account

1. Sign in to the AWS console → **QuickSight** (Amazon Quick Sight). If it is not set up yet, sign up; choose region **Asia Pacific (Mumbai) ap-south-1**.
2. Edition: **Enterprise** is recommended (needed later for embedding the dashboard into our own site and for row-level security). For this guide, all steps also work in Standard.
3. Your user needs the **Author** role to create datasets and analyses.

---

## 5. Step 2 – Create the six datasets

For each CSV in `quicksight/datasets/`:

1. **Datasets → New dataset → Upload a file** → choose the CSV.
2. In the preview choose **Edit settings and prepare data**.
3. Check the field types:

   | Field | Type |
   |---|---|
   | `date`, `planned_start`, `planned_end`, `baseline_*`, `actual_start`, `actual_end`, `report_date`, `last_report_date`, `as_of` | **Date** (format `yyyy-MM-dd`) |
   | `date_text` | **String** (keep as text – used by parameters and the 4D URL) |
   | percentages, costs, `spi`, `cpi`, `days_*`, counts, `*_order` | **Decimal** or **Integer** |
   | everything else (`status`, `is_past`, `viewer_url`, …) | **String** |

4. Name the dataset `bim4d-<file name>` (e.g. `bim4d-tasks`) and choose **Save & publish**. It is imported into SPICE.

Repeat for all six files. (Optional extra: also upload `data/construction1/schedule/schedule.csv` to show the raw plan.)

---

## 6. Step 3 – Create the analysis and parameters

1. **Analyses → New analysis** → pick `bim4d-tasks` → **Use in analysis**.
2. Add the other datasets: dataset selector (top of the *Data* pane) → **Add dataset** → add the remaining five. One analysis can use several datasets; each visual uses one.
3. Create parameters (*Parameters* → **+**):

   | Parameter | Type | Default value | Purpose |
   |---|---|---|---|
   | `pDate` | String | `2026-11-18` | As-of date for the KPI sheet and the 4D viewer |
   | `pTask` | String | `T-L1-STR` (or leave empty) | Task shown in the 4D viewer |

4. Add a control for `pDate`: parameter menu → **Add control** → *Dropdown* → *Link to a dataset field* → `bim4d-kpi_daily` · `date_text`. Users pick a date from the list.
5. Sheet layout: for every sheet that holds the 4D viewer, set **Sheet settings → Layout → Free-form** so the visual can be made large.

Optional calculated fields (in each dataset where needed):

```
Selected task       ifelse({task_code} = ${pTask}, 1, 0)                     (highlight the selected row)
Is selected date    ifelse({date_text} = ${pDate}, 1, 0)                     (filter / highlight)
Delay days          coalesce({days_overdue}, {days_stalled}, {days_late_start}, 0)
```

---

## 7. Step 4 – Build the sheets

Status colors (set via *Format visual → Colors* or conditional formatting on `status_label`) to match the 3D viewer:

| Status | Color |
|---|---|
| Completed | `#22C55E` |
| In progress | `#3B82F6` |
| Delayed | `#EF4444` |
| Stalled | `#F97316` |
| Late start | `#F9A8D4` |
| Not started | `#9CA3AF` |
| No schedule link | `#E5E7EB` |

### Sheet 1 – Overview

| Visual | Dataset | Setup |
|---|---|---|
| KPI "% complete" | kpi_daily | Value `percent_complete` (sum); filter `date_text = ${pDate}` (custom filter → *Use parameters*); target `planned_percent` |
| KPI "Schedule variance" | kpi_daily | Value `schedule_variance_pct`, same filter |
| KPI "SPI" / "CPI" | kpi_daily | Value `spi` / `cpi`, same filter |
| KPI "Delayed" / "Stalled" | kpi_daily | Value `tasks_delayed` / `tasks_stalled`, same filter |
| Line chart "S-curve" | kpi_daily | X `date` (day), values `planned_percent` and `percent_complete` (sum); planned shows the full plan, actual stops at the snapshot date |
| Donut "Tasks by status" | tasks | Group `status_label`, value count of `task_code` |
| Stacked horizontal bar "Elements by floor" | level_status_daily | Y `level` (sort by `level_order`), value `element_count`, group/color `status_label`; filter `date_text = ${pDate}` |
| Table "Needs attention" | tasks | Filter `needs_attention = yes`; columns `task_code`, `task_name`, `contractor`, `status_label`, `status_text`, `days_overdue`, `days_stalled`, `last_remarks`; conditional formatting on `status_label` |

Note: `tasks.csv` is the status on the snapshot date. For any other date use `task_status_daily` with the filter `date_text = ${pDate}`.

### Sheet 2 – 4D Viewer (the embedded site)

1. **Add visual → Custom visual content**.
2. *Customize visual* → *Custom content* URL:

   ```
   https://4d-bim.netlify.app/?task=<<$pTask>>&date=<<$pDate>>
   ```

   → **Apply**. Make the visual large (about **1200 × 650 px or more**: the viewer has a task list on the left and a details panel on the right).
3. Next to it, add a **Table** from `task_status_daily` with filter `date_text = ${pDate}`: columns `task_code`, `task_name`, `status_label`, `percent_complete`, `planned_percent`.
4. On that table: *Actions* → **Add action** → *Navigation action* → activation **Select** → target sheet **this same sheet** → *Parameters* → `pTask` = field `task_code`. → **Save**.
5. Keep the `pDate` control on this sheet.

Result: picking a date or clicking a task row reloads the 4D viewer showing that task highlighted on that date. Inside the viewer the user can still rotate, click elements, press Play and switch to its own Schedule / Dashboard tabs.

Other URLs the 4D site understands:

| URL | Opens |
|---|---|
| `https://4d-bim.netlify.app/` | Viewer, today = 18 Nov 2026 |
| `…/?date=2026-10-06` | Viewer on a date |
| `…/?task=T-L1-STR&date=…` | Viewer with a task selected |
| `…/?element=<GlobalId>&date=…` | Viewer with an element selected (use `elements.csv` → `global_id`) |
| `…/schedule/?date=…` | Gantt schedule |
| `…/dashboard/?date=…` | The site's own dashboard |

### Sheet 3 – Schedule

QuickSight has no native Gantt chart. Two options (use both):

- **Table** from `tasks`: `task_code`, `task_name`, `contractor`, `planned_start`, `planned_end`, `baseline_end`, `actual_start`, `actual_end`, `percent_complete`, `status_label`, `days_finish_variance`; data bars on `percent_complete`; conditional formatting on `status_label`.
- **Custom visual content** with `https://4d-bim.netlify.app/schedule/?date=<<$pDate>>` for the full Gantt.

### Sheet 4 – Trends and history

| Visual | Dataset | Setup |
|---|---|---|
| Line "Delayed / stalled tasks over time" | kpi_daily | X `date`, values `tasks_delayed`, `tasks_stalled`; filter `is_past = yes` |
| Heat map "Task status by week" | task_status_daily | Rows `task_name`, columns `date` (week), color `status_order` (min); filter `is_past = yes` |
| Line "Cost: planned vs earned vs actual" | kpi_daily | X `date`, values `planned_value`, `earned_value`, `actual_cost` |
| Bar "Progress by contractor" | tasks | X `contractor`, value average `percent_complete`; color `status_label` |
| Table "Progress reports" | progress_reports | `report_date`, `task_name`, `percent_complete`, `remarks`, `reported_by`, `source_file` |

### Open the viewer from any table (optional)

On any table with a `viewer_url` column: *Actions* → **Add action** → *URL action* → URL `<<viewer_url>>` (choose the field from the list) → *Open in a new browser tab*. A right-click (or click) on a row opens the 4D site at that task / element and date.

---

## 8. Step 5 – Publish and share

1. **Publish → Publish dashboard** → name `4D BIM – Duplex Residence`.
2. **Share → Share dashboard** → add the users or groups that should see it (Readers).
3. Open the dashboard as a reader and run the checks in §3.7 and §10.

---

## 9. Updating the data

### 9.1 Snapshot workflow (today)

When the demo data changes:

```powershell
# 1. new snapshot from the running local app
python demo\scripts\export_demo_data.py --today <YYYY-MM-DD>
# 2. new site build → redeploy to Netlify (drag demo\web\out or push to Git)
cd demo\web; npm run build; cd ..\..
# 3. new CSVs
python quicksight\scripts\build_datasets.py --site https://4d-bim.netlify.app
```

4. In QuickSight, for each dataset: **Datasets → bim4d-… → Edit dataset → Update file → Replace file** → choose the new CSV → *Save & publish*. Column names stay the same, so all visuals keep working.

### 9.2 Scheduled refresh from S3 (no manual re-upload)

1. Upload the CSVs to a private bucket, e.g. `s3://bim4d-reporting-<acc>/quicksight/datasets/`:
   `aws s3 sync quicksight\datasets s3://bim4d-reporting-<acc>/quicksight/datasets/`
2. Allow QuickSight to read the bucket: *Manage QuickSight → Security & permissions → AWS resources → Amazon S3* → select the bucket.
3. For each dataset create a manifest file, e.g. `tasks.manifest.json`:

   ```json
   {
     "fileLocations": [{ "URIs": ["s3://bim4d-reporting-<acc>/quicksight/datasets/tasks.csv"] }],
     "globalUploadSettings": { "format": "CSV", "delimiter": ",", "textqualifier": "\"", "containsHeader": "true" }
   }
   ```

4. **New dataset → S3** → data source name → upload or point to the manifest → prepare data (types as in §5) → publish.
5. Dataset → **Refresh → Add schedule** (e.g. daily 01:00 IST). Every refresh reads the latest files in S3.

### 9.3 Production (live data, no CSV files)

In production the same tables are produced automatically by the application's `export_analytics` job: database → status engine → Parquet in `s3://<app-bucket>/_analytics/` → Glue Data Catalog → Athena → QuickSight SPICE, refreshed by the API (`CreateIngestion`) after every import and once per day. The visuals in this guide map directly onto those tables (`tasks`, `status_daily`, views `v_delayed`, `v_progress_by_level`). The 4D viewer then points to our deployed site instead of the static demo, and the QuickSight dashboard can also be embedded inside our site. See `docs/PROJECT_WORKFLOW.md` §8 and `docs/AWS_SETUP_GUIDE.md` §12–14.

---

## 10. Test checklist

- [ ] All six datasets imported; no skipped rows; date columns typed as Date
- [ ] Overview on `pDate = 2026-11-18`: 40.8 % complete, planned 46.7 %, SPI 0.92, CPI 0.99, 1 delayed, 1 stalled
- [ ] Changing `pDate` to `2026-10-06`: 16.6 % complete; floor chart shows foundation complete and Level 1 slabs in progress
- [ ] Needs-attention table: Level 1 stairs (delayed 5 days) and Level 1 doors and windows (stalled 12 days)
- [ ] 4D Viewer sheet shows the 3D model; clicking "Level 1 stairs" in the table highlights it in 3D and the details panel says "Delayed by 5 days"
- [ ] Element counts in the 3D legend equal `elements.csv` counts (45 / 14 / 10 / 10 / 75 / 61)
- [ ] Dashboard opens for a Reader user

---

## 11. Troubleshooting

| Problem | Cause / fix |
|---|---|
| Custom visual is blank | URL must be **https**; open the URL in a new tab to check it loads. The site must allow iframes (the Netlify demo does). |
| 3D area grey or very slow | Visual too small or the browser has no WebGL (use a desktop Chrome / Edge). Enlarge the visual on a free-form sheet. |
| Viewer ignores the date | `pDate` must be text `YYYY-MM-DD` (use `date_text`, not a Date parameter). |
| Viewer shows no task on first load | `pTask` has no default value; set one, or it simply opens without a selection. |
| Clicking a row does nothing | The navigation action must target the **same sheet** and set `pTask` from `task_code`; activation *Select*. |
| Numbers differ from the site | Datasets and site are from different snapshots; rebuild both (§9.1). |
| S-curve "actual" continues to the end | Use `percent_complete` (empty after the snapshot), or filter `is_past = yes`. |
| Dates imported as text | Edit the dataset, change the field type to Date with format `yyyy-MM-dd`. |
| Custom visual missing in email reports | Expected: QuickSight does not include custom visual content in email reports. |
