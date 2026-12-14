# 4D BIM Construction Dashboard: Architecture

| | |
|---|---|
| Status | **Implemented (local mode, end to end).** AWS drivers are written but not yet deployed. See section 0 for what changed during implementation. |
| Revision | 4 |
| Source | `4D BIM Dashboard on AWS Architecture and Workflow (1).docx` |
| Stack | **Next.js (frontend only) + Python FastAPI (backend) + Python worker (same codebase)** |
| Sample data | `data/construction1/` (section 17) |

---

## 0. Implementation notes (revision 4)

Decisions taken while building. Where they differ from later sections, **this section wins**.

| Topic | As built |
|---|---|
| Roles | `admin` = create, upload, import, edit, assign tasks, manage users, view audit log. `viewer` = read only (viewer, schedule, dashboard). Enforced in every API route; the UI hides admin actions. |
| Login | Own database login. **Access token** = JWT (HS256, 15 min) in httpOnly cookie `access_token` (path `/`). **Refresh token** = random opaque token (7 days) in httpOnly cookie `refresh_token` (path `/api/v1/auth`), stored as SHA-256 in `refresh_tokens`. Every refresh **rotates** the token. Re-use of an old token after a 20 s grace window (two tabs refreshing together) revokes the whole session family. Logout revokes the family and puts the access-token `jti` on a Redis deny-list until it expires. The frontend refreshes automatically on `AUTH_TOKEN_EXPIRED` / `AUTH_REQUIRED` (single in-flight refresh). |
| Redis | Added. Used for login/refresh rate limiting and the revoked-access-token list. Fails open with a warning if Redis is down. On AWS: ElastiCache (or remove the rate limiter for a single instance). |
| Time zone | `APP_TIMEZONE=Asia/Kolkata` in `.env`. "Today" for status rules is the calendar date in that zone. Set `APP_TIMEZONE=UTC` for GMT. |
| GLB creation | Written by our own glTF writer (`modules/bim/processing/glb.py`) from IfcOpenShell triangulated geometry. One node per element, `node.name` and `node.extras.globalId` = IFC `GlobalId`, one primitive per IFC material (original colors kept for the "IFC colors" mode). `IfcConvert` and `gltfpack` are **not** needed. Meshopt/Draco compression can be added later for very large models. |
| Backend module name | BIM model versions live in `app/modules/bim/` (not `models/`, to avoid confusion with ORM models). API routes are `app/api/v1/<area>/routes.py`. |
| Python packages | `requirements.txt` (API) and `requirements-worker.txt` (adds ifcopenshell, numpy, pyarrow) instead of uv. |
| Password policy | Minimum 8 characters (`PASSWORD_MIN_LENGTH`). Argon2id hashes. |
| Late start color | Pink `#F9A8D4` (better separated from red "Delayed"). |
| Manual links | Implemented: admin selects one or many elements in 3D → "Assign task". Stored in `manual_task_links` by GlobalId; they replace the IFC codes for those elements and survive new model versions. "Reset to IFC code" removes them. |
| Seeding | `seed-folder` imports, for each new folder in `data/`: latest IFC, latest schedule, and **all** progress files in order (seed file first, then timestamped uploads), because progress is history. |
| Docker | Compose project `4d-bim` with `postgres`, `redis`, `backend`, `worker`, `frontend`. The worker always runs in Linux Docker (IfcOpenShell's native library is blocked by Windows Application Control on the dev machine). |
| Why a queue | IFC processing can take minutes, longer than an HTTP request should wait. The API stores a `jobs` row and returns at once; the worker does the work. **Locally the queue is the `jobs` table** (worker polls every 3 s, `FOR UPDATE SKIP LOCKED`), no SQS. On AWS the same row is created and SQS wakes Lambda/ECS. Schedule and progress imports are small and run directly in the API (no queue). |
| File size limits | `MAX_IFC_MB` (500), `MAX_SCHEDULE_MB` (20), `MAX_PROGRESS_MB` (20), each in `.env`. |
| Upload history / versions | Every file is kept unchanged in storage and recorded in `uploads` (name, size, SHA-256, uploader, time). The Uploads page lists all files per type as v1, v2, … with their result (model version, or import: applied counts / errors / not applied) and a download link for the original file (`GET /uploads/{id}/download`, admin). Each progress report stores the `import_id` it came from, so the task history shows "from progress v3 · file.csv". Corrections (same task + date) overwrite the row, and the old values go to `audit_log` (`progress.correct`). Old model versions keep their own elements; tasks removed from a schedule are kept as "not in current schedule" with all their progress. |
| Audit | `audit_log` records logins, lockouts, uploads, imports (preview/confirm/discard), progress corrections, model create/activate, manual links, construction and user changes. Admin page: Audit log. |
| URLs | Page state is in the URL so refresh, bookmarks and back/forward work: viewer `?date=&task=&element=` (replace, no history per click), schedule/dashboard `?date=`, dashboard `?view=quicksight`, uploads `?type=`, audit `?page=` (push), wizard `?code=&step=&schedule=&progress=` (push per step, restores after refresh). |
| AWS compute for the worker | **Lambda + SQS** for normal models (15 min standard). **Lambda Managed Instances** allow up to 90 min for async / event-source (SQS) invocations (Sept 2026) for large models; **ECS Fargate** when there is no time limit at all. **AWS Glue jobs are not used**: Glue is a Spark/ETL service for tabular data and does not suit IfcOpenShell geometry work. Only the **Glue Data Catalog** is used, as table definitions for Athena/QuickSight. |
| Tests | Not added in this iteration (on request). Verified manually: API statuses for 2026-11-18 equal section 17, auth flows, import rules, and the UI via headless browser screenshots. |

## 1. What we are building

A website that shows construction progress on a 3D building model. Engineers create the model in their own tools (Revit and similar). We only **use their exported files**: we do not build or edit 3D models.

The website shows:

- The 3D building, with every component (wall, slab, beam, door, stair...) **colored by its construction status**.
- Click any component, and a panel shows: name, type, floor, linked task, planned dates, actual dates, % complete, status in words (*Completed on time*, *Completed 5 days late*, *In progress*, *Delayed by 5 days*, *Stalled for 12 days*, *Not started*), cost planned vs actual, contractor, last remark, and progress history. Click another component and the panel switches to it.
- A **timeline slider**. Move it to any date and the building is recolored as it was (or is planned to be) on that date. This is the "4D".
- A task list (and later a Gantt). Click a task to highlight its components in 3D, and the reverse.
- A summary dashboard (KPIs, charts). On AWS this can be **Amazon QuickSight**.
- **Multiple constructions** (projects). Each has its own model, schedule and progress, fully separated.

### 1.1 Inputs (3 files per construction)

| # | File | Required | When | What it contains |
|---|---|---|---|---|
| 1 | **IFC model** (`.ifc`) | **Mandatory** at creation | Again whenever the design changes | 3D geometry + every element's `GlobalId`, type, floor, and its **TaskCode** |
| 2 | **Schedule** (`.csv`, MS Project `.xml`, or Primavera P6 `.xer`) | **Mandatory** at creation | Re-upload any time (full list) | Task code, name, planned start/end, cost, contractor |
| 3 | **Progress** (`.csv`) | Optional at creation | Upload any time (usually weekly/daily) | Per task and report date: % complete, actual dates, actual cost, remarks |

Only the admin uploads files. There is no site app or external integration in this version.

- **IFC** (Industry Foundation Classes) is the open, standard file format for building models. Revit, ArchiCAD, Tekla and others export it. It is a text file holding both the 3D shapes and the data of every element.
- **Schedule format** means the file type the planner saves the plan in. CSV is a simple table. MS Project saves `.xml`. Primavera P6 saves `.xer`. All three are converted to the same internal task rows.

### 1.2 How tasks are linked to 3D components (no mapping file)

The engineer writes a **task code** on each element while modelling. The schedule uses the **same code**. We match them exactly.

```
IFC element  (wall, GlobalId 2O2Fr$t4X7Zf8NOew3FLOH)
   └─ property set "4DBIM_Schedule" → TaskCode = "T-L1-WAL"
                                              │ exact match (trim + case-insensitive)
schedule.csv  task_code = "T-L1-WAL", "Level 1 walls", 2026-10-12 → 2026-10-30
progress.csv  task_code = "T-L1-WAL", 2026-10-28, 100 %
```

Rules (to share with the BIM engineer as a one-page convention):

1. Property set name **`4DBIM_Schedule`**, property **`TaskCode`** (text). A custom name is used because the `Pset_` prefix is reserved for official buildingSMART property sets.
2. Code format: letters, digits, `-`, `_`, `.`; max 50 characters. Example: `T-L1-WAL`. Use codes, not free text like "level 1 walls".
3. One element in several tasks (formwork, rebar, pour): separate codes with `;`, e.g. `T-L1-SLB-FW;T-L1-SLB-RB`.
4. Elements inside an assembly (stair flights in a stair, slabs in a roof) inherit the parent's code if they have none.
5. Fallback when there is no `4DBIM_Schedule.TaskCode`: the element's `Tag` (Revit "Mark") is read if `IFC_TASKCODE_FALLBACK=tag` is set for that construction.
6. A task may have no elements (for example "Site mobilisation"). It still appears in the schedule and dashboards.

After every model or schedule import, the system produces a **match report**:

- Elements with no code, or with a code not in the schedule.
- Tasks with no elements.
- Close-but-wrong codes (likely typos, using edit distance), e.g. `T-L1-WALL` vs `T-L1-WAL`.

Unmatched elements are shown light grey and labelled "No schedule link". Nothing is guessed or dropped.

### 1.3 Can the engineer add the task code before export?

Yes. It is done inside the modelling software, not on a website. Every major tool supports custom properties in IFC export:

| Tool | How |
|---|---|
| **Autodesk Revit** | 1. Create a **Shared Parameter** `TaskCode` (Text) for the needed categories (Walls, Floors, Structural Framing, Doors, Windows, Stairs, Roofs...). 2. Fill the values: per element in Properties, in bulk through a Revit **Schedule view** (editable table), by Excel round-trip, or with a **Dynamo** script (e.g. by level + category). 3. Export IFC → *Modify setup* → *Property Sets* → tick **"Export user defined property sets"** and select a mapping text file (below). |
| Graphisoft ArchiCAD | Create a custom *Property* `TaskCode`, then map it in the IFC Translator (*Property Mapping*) to `4DBIM_Schedule.TaskCode`. |
| Tekla Structures | User-defined attribute, exported via the IFC property set configuration. |
| Bonsai (formerly BlenderBIM, free) | Opens an existing IFC and adds/edits property sets directly. Useful if the IFC already exists and the engineer cannot re-export. |

Revit user-defined property set mapping file (`4DBIM_PropertySets.txt`, tab separated):

```
PropertySet:	4DBIM_Schedule	I	IfcElement
	TaskCode	Text	TaskCode
```

Autodesk Construction Cloud / BIM 360 and Navisworks TimeLiner are not needed. TimeLiner links are not exported to IFC, so they cannot be used for this.

> The free tool and exact menu names depend on the software version. We will verify the Revit export with the engineer's first real model (Phase 0).

---

## 2. Decisions

| Topic | Decision |
|---|---|
| Frontend | **Next.js** (App Router, TypeScript). UI only, no business logic in Next.js server routes. |
| Backend | **Python FastAPI**. All business logic, auth, imports, status rules. |
| Worker | **Python, same `backend/` codebase**, separate entry point. Runs IFC processing. |
| IFC library | **IfcOpenShell** (Python) for reading + our own GLB writer (section 0) |
| 3D viewer | **Three.js** via React Three Fiber, loading **GLB**; each mesh named by IFC `GlobalId` |
| Database | **PostgreSQL** (Docker locally, Amazon RDS on AWS) |
| Storage | Driver: `local` folder `data/` **or** `s3` bucket. **Same folder layout** in both. |
| Jobs | Driver: `local` (DB table + polling worker) **or** `sqs` (SQS → Lambda or ECS Fargate) |
| Analytics | Driver: `builtin` (own charts) **or** `quicksight` (embedded dashboard) |
| Auth | **Own database login.** Admin + viewer seeded from env; Argon2id hashes; 15-min JWT access token + rotating 7-day refresh token, both httpOnly cookies. No Cognito. |
| AWS credentials | **Never in code or env files.** IAM role on EC2 / Lambda / ECS + SDK default credential chain. Only `AWS_REGION` and resource names are configured. |
| Environments | `local`, `dev`, `production`, each with its own env file |

### 2.1 Why this stack (summary of the discussion)

- **Python backend**: IfcOpenShell (the most complete open IFC library) is Python/C++. With a Python backend, the API, the worker and the status rules are all in one language and one codebase. Go was rejected because it has no mature IFC library.
- **Next.js frontend**: routing, layouts and build tooling are included; the 3D viewer runs client-side (`dynamic import`, no SSR).
- **Status rules live only in Python.** The frontend never re-implements them. For the timeline slider, the backend sends a pre-computed **status timeline** (section 8.4) so the slider is instant without duplicating logic.

---

## 3. System overview

```mermaid
flowchart LR
  Admin((Admin)) -->|upload IFC / schedule / progress| FE
  Viewer((User)) -->|view 3D, click, slider| FE

  subgraph Browser
    FE[Next.js UI<br/>Three.js viewer, panels, slider, charts]
  end

  FE -->|/api/v1 JSON, cookie auth| API[FastAPI backend]
  FE -->|GLB download, signed URL| ST

  API <--> DB[(PostgreSQL)]
  API -->|save files| ST[(Storage<br/>local data/ or S3)]
  API -->|enqueue| Q[[Queue<br/>DB table or SQS]]
  Q --> W[Python worker<br/>IfcOpenShell + GLB writer]
  W -->|read IFC, write GLB + elements.json| ST
  W -->|elements, task codes, job status| DB

  API -->|aws only: Parquet export| AN[(S3 _analytics/)]
  AN --> ATH[Athena + Glue] --> QS[QuickSight SPICE]
  API -->|aws only: embed URL| QS
  QS -.->|iframe| FE
```

---

## 4. Storage layout (local and S3 are identical)

Local: `LOCAL_DATA_DIR=./data`. AWS: `s3://<S3_BUCKET>/` with the same keys. The **construction code** (e.g. `construction1`) is the folder name. It is unique, lowercase, and cannot change after creation.

```
data/                                   # = s3://<bucket>/
├── construction1/
│   ├── ifc/
│   │   ├── model.ifc                   # seed file (sample)
│   │   └── 20261118T101500Z_model.ifc  # later uploads: UTC timestamp + original name
│   ├── schedule/
│   │   ├── schedule.csv
│   │   └── 20261125T090000Z_schedule.xer
│   ├── progress/
│   │   ├── progress.csv
│   │   └── 20261120T170000Z_progress.csv
│   └── processed/                      # written by the worker, never by users
│       └── v1/
│           ├── model.glb               # optimized web 3D (Draco/Meshopt)
│           └── elements.json           # GlobalId → class, name, level, task codes, properties
├── construction2/
│   └── ...
└── _analytics/                         # aws only, Parquet for Athena/QuickSight
    ├── tasks/construction=construction1/part-0.parquet
    ├── elements/construction=construction1/part-0.parquet
    └── status_daily/construction=construction1/date=2026-11-18/part-0.parquet
```

Rules:

- **Uploaded files are never overwritten or deleted.** Each upload gets a timestamp prefix. The database records which file is the current one.
- The database is the source of truth for what is active. The folder is the archive of every file ever uploaded.
- Every key is built by one function (`storage_keys.py`) so local and S3 can never drift.
- **Seeding from the folder (local)**: `python -m app.cli seed-folder` scans `data/*/`. For each folder not yet in the database, it creates the construction (code = folder name) and imports the files found, in order: IFC → schedule → progress, using the same services as the UI. This is how the sample data is loaded.

---

## 5. Input file specifications (fixed formats)

### 5.1 IFC

| Item | Rule |
|---|---|
| Schemas | IFC2X3 and IFC4 (IFC4X3 when IfcOpenShell support is confirmed) |
| Max size | `MAX_IFC_MB` (default 500) |
| Task code | `4DBIM_Schedule.TaskCode` (section 1.2) |
| Levels | From `IfcBuildingStorey` containment |
| Stable IDs | `GlobalId` must stay the same between versions of the model. The worker reports added / removed / changed IDs when a new version is uploaded. |

### 5.2 Schedule CSV (UTF-8, comma separated, header row required)

| Column | Required | Format | Example |
|---|---|---|---|
| `task_code` | yes | `^[A-Za-z0-9._-]{1,50}$`, unique in the file | `T-L1-WAL` |
| `task_name` | yes | text, max 200 | `Level 1 walls` |
| `wbs` | no | text, used for grouping/sorting | `3.2` |
| `planned_start` | yes | `YYYY-MM-DD` | `2026-10-12` |
| `planned_end` | yes | `YYYY-MM-DD`, ≥ `planned_start` | `2026-10-30` |
| `planned_cost` | no | number ≥ 0 | `61000` |
| `contractor` | no | text, max 200 | `XYZ Masonry` |

Unknown extra columns are rejected (to catch typos in headers). Column order does not matter.

### 5.3 Schedule XML / XER (converted to the same rows)

| Our field | MS Project XML (`<Task>`) | Primavera P6 XER (`TASK` table) |
|---|---|---|
| `task_code` | Custom field configured per construction (default `Text1`); falls back to `WBS` | `task_code` (Activity ID) |
| `task_name` | `Name` | `task_name` |
| `wbs` | `WBS` | WBS path from `PROJWBS` |
| `planned_start` / `planned_end` | `Start` / `Finish` (baseline if present: `Baseline/Start`) | `target_start_date` / `target_end_date` |
| `planned_cost` | `Cost` | from `TASKRSRC` target cost (optional) |
| % complete, actual dates | `PercentComplete`, `ActualStart`, `ActualFinish` | `phys_complete_pct`, `act_start_date`, `act_end_date` |

Summary tasks (MS Project) and WBS nodes (P6) are not imported as tasks. If the file carries % complete, it creates progress reports dated at the file's status date (MS Project `StatusDate`, P6 data date `last_recalc_date`), shown in the import preview.

### 5.4 Progress CSV (UTF-8, comma separated, header row required)

| Column | Required | Format | Example |
|---|---|---|---|
| `task_code` | yes | must exist in this construction's schedule | `T-L1-BEM` |
| `report_date` | yes | `YYYY-MM-DD`, not in the future | `2026-11-17` |
| `percent_complete` | yes | number 0–100 | `65` |
| `actual_start` | no | `YYYY-MM-DD` | `2026-10-26` |
| `actual_end` | no | `YYYY-MM-DD`; expected when 100 % | |
| `actual_cost` | no | number ≥ 0, cumulative to date | `15500` |
| `remarks` | no | text, max 1000 | `Steel delivery received` |
| `reported_by` | no | text/email | `site.engineer@example.com` |

One file may contain many rows per task (history). `(task_code, report_date)` must be unique within the file.

### 5.5 Linking files to a construction

Files are always uploaded **inside a selected construction** (URL `/constructions/construction1/...`) and saved under its folder. Task codes only need to be unique **within one construction**: `T-L1-WAL` in `construction1` and in `construction2` are different tasks. A progress file can never touch another construction's tasks because every lookup is scoped by `construction_id`.

---

## 6. Import rules

### 6.1 Common to all imports (two steps: preview, then confirm)

1. **Upload**: file saved to storage, row created in `uploads` (sha256, size, original name).
2. **Validate + preview**: parse every row; check formats and references. Result: `X to create, Y to update, Z unchanged, N errors, M warnings`, plus a row-by-row error list.
3. **Confirm**: only possible when there are **0 errors**. All changes are applied in **one database transaction** (all or nothing). Warnings do not block.
4. Recorded in `imports` with counts and errors. Admin can download the error list as CSV.
5. Uploading the same file again (same sha256) shows a warning "identical to import #12".

### 6.2 Schedule import (full list each time, upsert by `task_code`)

| Case | Result |
|---|---|
| Code exists | **Update** name, wbs, planned dates, cost, contractor. **Baseline dates are kept** from the first import, so "originally planned vs current plan" can be shown. |
| Code is new | **Create** the task. It links to elements automatically if any element has that code. |
| Code in database but not in the file | **Kept, not deleted.** Marked `in_current_schedule = false` and listed in the preview. The admin can delete it explicitly (blocked if it has progress, unless forced). Inactive tasks are hidden from the 3D view by default. |
| Nothing changed | Counted as unchanged. |

### 6.3 Progress import (append history)

| Case | Result |
|---|---|
| New `(task_code, report_date)` | **Insert** a progress report. |
| Same `(task_code, report_date)`, same values | Unchanged, skipped. |
| Same `(task_code, report_date)`, different values | **Update** (correction). Old values stored in `audit_log`. |
| `task_code` not in schedule | **Error** (upload/fix the schedule first). |
| % lower than previous report | **Warning** (rework is possible). |
| 100 % with no `actual_end` | **Warning**; `actual_end` set to `report_date`. |
| `actual_start` empty but % > 0 | **Warning**; `actual_start` set to the first report date with % > 0. |

### 6.4 Model (IFC) import

1. Upload → `model_versions` row (`status = processing`) → `process_model` job queued.
2. Worker: extract elements, convert to GLB, write `processed/v{n}/`, insert elements and task codes, compute ID diff vs previous version.
3. On success, the new version becomes **active** automatically (admin can switch back to an older version). On failure, `status = failed` with the error; the previous version stays active.

### 6.5 Creating a construction (wizard)

1. Details: code, name, location, (optional) stall days.
2. Upload IFC (**required**).
3. Upload schedule (**required**) → preview → confirm.
4. Upload progress (optional, can be skipped) → preview → confirm.
5. Construction status: `draft` → `processing` (model job running) → `ready`. It is visible to viewers only when `ready`.

---

## 7. Matching

No mapping table is stored. The link is a **join on `(construction_id, task_code)`** between `element_task_codes` and `tasks`. Therefore:

- A new schedule import links new tasks to existing elements immediately.
- A new model version links its elements to existing tasks immediately.
- Codes are normalized on write: trimmed, uppercase.

Fallback for elements the engineer could not code: `manual_task_links (construction_id, global_id, task_code)` set by the admin in the UI (Phase 4). Manual links are added to the join.

---

## 8. Status engine (single source of truth, Python)

Location: `backend/app/modules/status/engine.py`. Pure functions, no database access, fully unit-tested.

### 8.1 Task status on a date `D`

Input: task (planned dates), its progress reports up to and including `D`, construction settings (`stall_days`, default 7).
`P` = % from the latest report on or before `D` (0 if none). `last_change` = the latest report date on which % increased.

| Priority | Status | Rule | Color |
|---|---|---|---|
| 1 | **Completed** | `P = 100` | Green `#22C55E` |
| 2 | **Stalled** | `0 < P < 100` and `D − last_change > stall_days` | Orange `#F97316` |
| 3 | **Delayed** | `P < 100` and `D > planned_end` | Red `#EF4444` |
| 4 | **Late start** | `P = 0` and `D > planned_start` (rule can be switched off per construction) | Pink `#F9A8D4` |
| 5 | **In progress** | `P > 0`, or `P = 0` and `D > planned_start` when the late-start rule is off | Blue `#3B82F6` |
| 6 | **Not started** | `P = 0` and `D ≤ planned_start` | Translucent grey `#9CA3AF` |
| – | No schedule link | element has no matching task | Light grey `#E5E7EB` |

Text shown with each status:

- Completed: "Completed on 2026-10-14, **5 days late**" / "on time" / "2 days early" (`actual_end − planned_end`).
- Delayed: "**Delayed by 5 days**, 60 % complete, planned finish 2026-11-13".
- Stalled: "**No progress for 12 days** (last update 2026-11-06), 40 % complete". If also past the end date: "+ overdue by N days".
- In progress: "65 % complete, finish planned 2026-11-27 (9 days left)".
- Not started: "Starts 2026-12-07 (in 19 days)".

### 8.2 Element status

An element with one task takes that task's status. With several tasks: % = average weighted by task duration; status = the highest-priority status among its tasks (rule table order).

### 8.3 Settings per construction

`stall_days`, colors, and the late-start rule on/off are stored on the construction and editable by the admin. Defaults come from config.

### 8.4 Timeline for the slider

Status only changes on specific dates (planned start/end, report dates, report date + stall days). The backend returns, per task, a short list of segments:

```
T-L1-DRW: [ {from: 2026-08-03, status: not_started, pct: 0},
            {from: 2026-11-03, status: late_start, pct: 0},
            {from: 2026-11-06, status: in_progress, pct: 40},
            {from: 2026-11-14, status: stalled, pct: 40} ]
```

The frontend only **looks up** the segment for the slider date; it contains no rules. One request per page load; scrubbing is instant. Clicking an element still calls the details endpoint for full text and history.

---

## 9. End-to-end flows

### 9.1 Create construction and process the model

```mermaid
sequenceDiagram
  actor Admin
  participant FE as Next.js
  participant API as FastAPI
  participant ST as Storage (data/ or S3)
  participant DB as PostgreSQL
  participant Q as Queue (DB or SQS)
  participant W as Worker

  Admin->>FE: New construction (code, name)
  FE->>API: POST /constructions
  API->>DB: insert construction (draft)
  Admin->>FE: Choose model.ifc
  FE->>API: POST /constructions/{code}/uploads (kind=ifc)
  API-->>FE: upload target (local: API URL / aws: S3 presigned PUT)
  FE->>ST: upload file
  FE->>API: POST /constructions/{code}/models {upload_id}
  API->>DB: model_version v1 (processing), job row
  API->>Q: enqueue process_model
  Q->>W: job
  W->>ST: read ifc/<file>.ifc
  W->>W: IfcOpenShell extract + triangulate → GLB (node = GlobalId)
  W->>ST: write processed/v1/model.glb, elements.json
  W->>DB: insert elements + task codes, v1 = ready/active
  Admin->>FE: Upload schedule.csv → preview → confirm
  FE->>API: POST /imports (kind=schedule) → POST /imports/{id}/confirm
  API->>DB: upsert tasks (one transaction)
  Admin->>FE: (optional) progress.csv → preview → confirm
  API->>DB: insert progress reports
  API-->>FE: match report + construction ready
```

### 9.2 User views the construction

```mermaid
sequenceDiagram
  actor U as User
  participant FE as Next.js
  participant API as FastAPI
  participant ST as Storage

  U->>FE: open /constructions/construction1
  FE->>API: GET /constructions/construction1 (active model, settings)
  FE->>API: GET /models/{id}/glb-url
  API-->>FE: signed URL (S3) or /api/v1/files/... (local)
  FE->>ST: download model.glb
  FE->>API: GET /constructions/construction1/timeline
  API-->>FE: tasks + segments + element→task codes
  FE->>FE: color meshes for slider date (today)
  U->>FE: click wall (mesh name = GlobalId)
  FE->>API: GET /constructions/construction1/elements/{globalId}?as_of=2026-11-18
  API-->>FE: element, tasks, status text, history, cost
  U->>FE: move slider → recolor locally
```

### 9.3 Later updates

- New progress file → preview → confirm → the next page load or refresh shows new colors. The open page refetches the timeline after a confirm.
- New schedule file → upsert → new colors.
- New IFC → new model version → worker → becomes active.
- AWS only: each confirm queues an `export_analytics` job → Parquet → `CreateIngestion` → QuickSight refreshed.

---

## 10. Backend (Python)

### 10.1 Libraries

| Concern | Library |
|---|---|
| Web framework | FastAPI + Uvicorn (Gunicorn with Uvicorn workers in production) |
| Validation, schemas | Pydantic v2 |
| Settings | pydantic-settings |
| ORM / migrations | SQLAlchemy 2.x + Alembic, driver psycopg 3 |
| Password hashing | argon2-cffi (Argon2id) |
| JWT | PyJWT (HS256, secret from env / Secrets Manager); refresh tokens opaque + hashed |
| Redis | redis-py (rate limits, revoked access tokens) |
| Logging | structlog (JSON in dev/production, pretty console in local) |
| IFC | ifcopenshell (+ numpy) and the built-in GLB writer |
| XML (MS Project) | lxml (with `resolve_entities=False`, no network) |
| CSV | stdlib `csv` + Pydantic row models (no pandas) |
| Parquet (aws) | pyarrow |
| AWS | boto3 (S3, SQS, QuickSight, SES) |
| Rate limiting | In-process limiter + DB lockout (single instance). Redis only if we run more than one API instance. |
| Tests / quality | pytest, httpx, ruff, mypy |
| Package management | uv (`pyproject.toml` + lockfile) |

Versions: latest stable at project start, pinned in the lockfile.

### 10.2 Folder tree

```
backend/
├── app/
│   ├── main.py                          # app factory: middleware, routers, exception handlers, lifespan
│   ├── cli.py                           # seed-admin, seed-folder, recompute, export-analytics
│   │
│   ├── core/                            # framework plumbing, no business logic
│   │   ├── config.py                    # Settings (pydantic-settings), loads .env.{APP_ENV}
│   │   ├── logging.py                   # structlog setup, get_logger(), request context binding
│   │   ├── ids.py                       # Snowflake ID generator — generate_id()
│   │   ├── exceptions.py                # AppError(status, code, message, details) + subclasses
│   │   ├── error_handlers.py            # AppError / validation / HTTP / unhandled → JSON envelope
│   │   ├── security.py                  # hash/verify password, issue/verify JWT, get_current_user, require_role
│   │   ├── middleware.py                # request_id, timing/access log, CORS, security headers
│   │   └── rate_limit.py                # login/upload rate limits
│   │
│   ├── db/
│   │   ├── session.py                   # engine, sessionmaker, get_db()
│   │   ├── base.py                      # declarative Base, imports all models for Alembic
│   │   └── migrations/                  # Alembic versions
│   │
│   ├── integrations/                    # drivers, selected by config
│   │   ├── storage/
│   │   │   ├── base.py                  # StorageProvider: put, get, open, exists, list, signed_url, upload_target
│   │   │   ├── local.py                 # LOCAL_DATA_DIR
│   │   │   ├── s3.py                    # boto3, presigned PUT/GET
│   │   │   └── keys.py                  # ALL storage key builders (section 4)
│   │   ├── queue/
│   │   │   ├── base.py                  # QueueProvider: enqueue(job)
│   │   │   ├── local.py                 # jobs table (picked by local runner)
│   │   │   └── sqs.py
│   │   ├── email/{base,smtp,ses}.py     # delay/stall alerts
│   │   └── quicksight.py                # embed URL, CreateIngestion
│   │
│   ├── api/
│   │   └── v1/
│   │       ├── router.py                # aggregates every v1 router
│   │       ├── health/routes.py         # GET /health, /ready
│   │       ├── auth/routes.py           # login, logout, me, change-password
│   │       ├── users/routes.py          # admin: viewer/admin user CRUD
│   │       ├── constructions/routes.py  # CRUD, settings
│   │       ├── uploads/routes.py        # upload targets, local upload endpoint
│   │       ├── models/routes.py         # model versions, activate, glb-url, id diff
│   │       ├── imports/routes.py        # schedule & progress: create(preview), confirm, discard, list, errors.csv
│   │       ├── tasks/routes.py          # task list, task detail
│   │       ├── status/routes.py         # timeline, status?as_of, element detail
│   │       ├── reports/routes.py        # match report
│   │       ├── dashboard/routes.py      # KPIs and chart data (builtin analytics)
│   │       ├── analytics/routes.py      # QuickSight embed URL
│   │       ├── files/routes.py          # local mode only: authenticated file streaming
│   │       ├── jobs/routes.py           # job status
│   │       └── audit/routes.py          # admin: audit log
│   │
│   ├── modules/                         # business logic, one folder per concern
│   │   ├── auth/{models,schemas,repository,service}.py          # users, login attempts, lockout
│   │   ├── constructions/{models,schemas,repository,service}.py
│   │   ├── uploads/{models,schemas,repository,service}.py       # uploads table, checksum, size/type checks
│   │   ├── models/                      # BIM model versions (not ORM "models")
│   │   │   ├── models.py                # model_versions, elements, element_task_codes
│   │   │   ├── schemas.py
│   │   │   ├── repository.py
│   │   │   ├── service.py               # create version, activate, diff
│   │   │   └── processing/              # used by the worker only
│   │   │       ├── extract.py           # IfcOpenShell: elements, levels, psets, task codes
│   │   │       ├── glb.py               # glTF 2.0 binary writer (node = GlobalId)
│   │   │       └── pipeline.py          # process_model job
│   │   ├── schedule/
│   │   │   ├── models.py                # tasks
│   │   │   ├── schemas.py               # ScheduleRow
│   │   │   ├── repository.py
│   │   │   ├── parsers/{csv_parser,msp_xml_parser,p6_xer_parser}.py   # → list[ScheduleRow]
│   │   │   └── service.py               # preview + upsert rules (6.2)
│   │   ├── progress/
│   │   │   ├── models.py                # progress_reports
│   │   │   ├── schemas.py               # ProgressRow
│   │   │   ├── repository.py
│   │   │   ├── parser.py
│   │   │   └── service.py               # preview + append/correct rules (6.3)
│   │   ├── imports/{models,schemas,repository,service}.py       # import records, preview/confirm orchestration
│   │   ├── matching/service.py          # joins + match report + typo suggestions
│   │   ├── status/
│   │   │   ├── engine.py                # PURE rules (section 8)
│   │   │   ├── timeline.py              # segments for the slider
│   │   │   ├── texts.py                 # human-readable status sentences
│   │   │   └── service.py               # loads data, calls engine
│   │   ├── dashboard/service.py         # KPIs: % complete, delayed count, cost variance, by level
│   │   ├── analytics/
│   │   │   ├── export.py                # Parquet export to _analytics/
│   │   │   └── service.py               # ingestion trigger, embed URL
│   │   ├── jobs/{models,schemas,repository,service}.py          # jobs table, retries
│   │   └── audit/{models,schemas,repository,service}.py
│   │
│   ├── worker/
│   │   ├── handlers.py                  # job type → function (process_model, export_analytics, send_alerts)
│   │   ├── local_runner.py              # polls jobs table (SELECT … FOR UPDATE SKIP LOCKED)
│   │   ├── lambda_handler.py            # SQS event → handlers
│   │   └── ecs_runner.py                # long-polls SQS (large models)
│   │
│   └── utils/                           # small pure helpers (dates, codes normalization, csv)
│
├── tests/
│   ├── unit/                            # engine, parsers, import rules, matching
│   └── integration/                     # API + Postgres + local storage, using data/construction1
├── Dockerfile                           # multi-stage targets: api, worker, worker-lambda
├── alembic.ini
├── pyproject.toml
├── requirements.txt / requirements-worker.txt
├── .env.example
├── .env.local                           # git-ignored
├── .env.dev                             # git-ignored
└── .env.production                      # git-ignored
```

Layering rule: `api` (HTTP only) → `service` (rules, transactions) → `repository` (SQL only). Routes never touch the ORM directly; repositories never raise HTTP errors.

### 10.3 API (v1)

All paths start with `/api/v1`. `A` = admin only, `V` = any logged-in user.

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | Email + password → sets httpOnly cookie |
| POST | `/auth/logout` | V | Clears cookie, revokes session |
| GET | `/auth/me` | V | Current user |
| POST | `/auth/change-password` | V | |
| GET/POST/PATCH | `/users`, `/users/{id}` | A | Manage users (activate/deactivate) |
| GET/POST | `/constructions` | V / A | List / create |
| GET/PATCH | `/constructions/{code}` | V / A | Detail / update settings |
| POST | `/constructions/{code}/archive` | A | Hide (no hard delete) |
| POST | `/constructions/{code}/uploads` | A | Get upload target for `kind` = ifc/schedule/progress |
| PUT | `/uploads/{upload_id}/content` | A | Local mode only: receive file |
| POST | `/uploads/{upload_id}/complete` | A | Verify size/checksum after upload |
| GET/POST | `/constructions/{code}/models` | V / A | List versions / create from upload |
| POST | `/models/{id}/activate` | A | Switch active version |
| GET | `/models/{id}/glb-url` | V | Signed URL to GLB |
| GET | `/models/{id}/diff` | A | GlobalId changes vs previous version |
| GET/POST | `/constructions/{code}/imports` | A | List / create (validate + preview) schedule or progress import |
| GET | `/imports/{id}` | A | Preview: counts, errors, warnings, changes |
| POST | `/imports/{id}/confirm` | A | Apply (one transaction) |
| POST | `/imports/{id}/discard` | A | |
| GET | `/imports/{id}/errors.csv` | A | Download row errors |
| GET | `/constructions/{code}/tasks` | V | Tasks with status `?as_of=` |
| DELETE | `/tasks/{id}` | A | Explicit delete of an inactive task |
| GET | `/constructions/{code}/timeline` | V | Segments for the slider (8.4) |
| GET | `/constructions/{code}/elements/{global_id}` | V | Details panel `?as_of=` |
| GET | `/constructions/{code}/match-report` | A | Section 1.2 |
| GET | `/constructions/{code}/dashboard` | V | KPIs and chart data `?as_of=` |
| GET | `/constructions/{code}/analytics/embed-url` | V | QuickSight (aws) |
| GET | `/files/{key}` | V | Local mode only: stream file |
| GET | `/jobs/{id}` | A | Job status |
| GET | `/audit` | A | Audit log |
| GET | `/health`, `/ready` | public | Liveness / DB + storage check |

Lists use `?page=&page_size=` (max 200) and return `meta.total`.

### 10.4 Response envelope and errors

Success:

```json
{ "data": { ... }, "meta": { "request_id": "01J...", "page": 1, "page_size": 50, "total": 16 } }
```

Error:

```json
{ "error": { "code": "IMPORT_HAS_ERRORS", "message": "The file has 3 invalid rows.",
             "details": [{ "row": 4, "column": "planned_end", "message": "Before planned_start" }],
             "request_id": "01J..." } }
```

| Code | HTTP | When |
|---|---|---|
| `VALIDATION_ERROR` | 422 | Request body/query invalid |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong email/password (same message for both) |
| `AUTH_ACCOUNT_LOCKED` | 423 | Too many failed logins |
| `AUTH_REQUIRED` | 401 | No/expired session |
| `FORBIDDEN` | 403 | Role not allowed |
| `NOT_FOUND` | 404 | Construction, model, task, element |
| `CONFLICT` | 409 | Duplicate construction code, import already confirmed |
| `FILE_TOO_LARGE` / `FILE_TYPE_NOT_ALLOWED` | 413 / 415 | Upload checks |
| `IMPORT_HAS_ERRORS` | 422 | Confirm attempted with errors |
| `IFC_INVALID` | 422 | Worker could not parse the IFC |
| `RATE_LIMITED` | 429 | |
| `STORAGE_UNAVAILABLE` / `QUEUE_UNAVAILABLE` | 503 | Driver failures |
| `INTERNAL_ERROR` | 500 | Unhandled; details hidden in dev/production |

Rules: every error has a `request_id` that also appears in the logs. Stack traces are only returned in `local`. The frontend maps `code` → user message (`errorCodes.ts`).

### 10.5 Logging

- One JSON line per event in `dev` and `production` (stdout → CloudWatch Logs). Pretty, colored output in `local`.
- Standard fields: `timestamp`, `level`, `event`, `env`, `service` (`api`/`worker`), `request_id`, `user_id`, `construction`, `job_id`, `duration_ms`.
- Access log per request (method, path, status, duration). Job start/finish/fail with duration.
- **Never logged**: passwords, JWTs, cookies, presigned URLs, file contents.
- `LOG_LEVEL`: local `DEBUG`, dev `INFO`, production `INFO`.

---

## 11. Worker

| Item | Decision |
|---|---|
| Code | `backend/app/worker/` and `modules/*/processing`, same package as the API |
| Jobs | `process_model`, `export_analytics` (aws), `send_alerts` |
| Local | `python -m app.worker.local_runner`: polls the `jobs` table every `WORKER_POLL_SECONDS`, `FOR UPDATE SKIP LOCKED` |
| AWS small/medium models | **Lambda** (container image, target `worker-lambda`), triggered by SQS; up to 15 min / 10 GB memory |
| AWS large models | **ECS Fargate** task (target `worker`) long-polling SQS; no time limit. Chosen by `WORKER_RUNTIME`. |
| Retries | 3 attempts with backoff; then `failed` with error; SQS dead-letter queue on AWS |
| Idempotent | Re-running a job overwrites only its own `processed/v{n}/` output and rows for that version |

`process_model` steps:

1. Download IFC to a temp dir (streaming).
2. IfcOpenShell: for every `IfcElement` → `GlobalId`, class, name, level, `Tag`, `4DBIM_Schedule.TaskCode` (with aggregate inheritance), key properties and quantities → `elements.json` + DB rows.
3. `IfcConvert model.ifc model.glb --use-element-guids` so each node is named by `GlobalId` (exact flags confirmed in Phase 0; fallback is IfcOpenShell geometry iterator + our own GLB writer).
4. `gltfpack` (Meshopt compression) → final `model.glb`.
5. ID diff vs previous version; match report; version `ready` + active.

> IfcOpenShell's native library is blocked by Windows Application Control on the current development machine. The worker therefore runs in **Docker (Linux)** locally as well. The API can run natively or in Docker.

---

## 12. Frontend (Next.js)

### 12.1 Libraries

| Concern | Library |
|---|---|
| Framework | Next.js (App Router), React, TypeScript |
| Styling / UI | Tailwind CSS, shadcn/ui, lucide-react icons |
| Server state | TanStack Query |
| UI state | Zustand (selected element, slider date, panel open) |
| HTTP | fetch wrapper (`api/client.ts`) with `credentials: 'include'` |
| Forms | react-hook-form + zod |
| 3D | three, @react-three/fiber, @react-three/drei (GLTF loader, OrbitControls, Bounds), Meshopt decoder |
| Charts (builtin) | Recharts |
| Gantt | frappe-gantt (MIT), wrapped in a component (Phase 3) |
| File upload | react-dropzone |
| QuickSight | amazon-quicksight-embedding-sdk |
| Quality | ESLint, Prettier, Vitest; Playwright later |

### 12.2 Folder tree

```
frontend/
├── src/
│   ├── app/                                  # Next.js App Router
│   │   ├── layout.tsx                        # providers (QueryClient, theme, toaster)
│   │   ├── (auth)/
│   │   │   └── login/page.tsx
│   │   ├── (app)/                            # requires login (middleware.ts checks cookie)
│   │   │   ├── layout.tsx                    # top bar, user menu
│   │   │   ├── page.tsx                      # constructions list (cards with % and status counts)
│   │   │   ├── constructions/
│   │   │   │   ├── new/page.tsx              # admin wizard: details → IFC → schedule → progress (optional)
│   │   │   │   └── [code]/
│   │   │   │       ├── page.tsx              # MAIN VIEW: 3D + details panel + slider + legend + task list
│   │   │   │       ├── tasks/page.tsx        # task table / Gantt
│   │   │   │       ├── dashboard/page.tsx    # KPIs + charts (builtin or QuickSight)
│   │   │   │       ├── uploads/page.tsx      # admin: upload model/schedule/progress, import history
│   │   │   │       ├── imports/[id]/page.tsx # admin: preview, errors, confirm
│   │   │   │       ├── match-report/page.tsx # admin
│   │   │   │       ├── models/page.tsx       # admin: versions, activate, diff
│   │   │   │       └── settings/page.tsx     # admin: stall days, colors
│   │   │   └── admin/
│   │   │       ├── users/page.tsx
│   │   │       └── audit-log/page.tsx
│   │   ├── not-found.tsx
│   │   └── error.tsx                         # global error boundary
│   │
│   ├── middleware.ts                         # redirect to /login when no session cookie
│   │
│   ├── api/                                  # plain functions calling FastAPI
│   │   ├── client.ts                         # base URL, credentials, timeout, request id
│   │   ├── envelope.ts                       # unwrap { data, meta } / throw ApiError from { error }
│   │   ├── errorCodes.ts                     # error.code → user message
│   │   ├── auth.api.ts
│   │   ├── users.api.ts
│   │   ├── constructions.api.ts
│   │   ├── uploads.api.ts                    # target → PUT (local or S3) → complete
│   │   ├── models.api.ts
│   │   ├── imports.api.ts
│   │   ├── tasks.api.ts
│   │   ├── status.api.ts                     # timeline, element detail
│   │   ├── reports.api.ts
│   │   ├── dashboard.api.ts
│   │   ├── analytics.api.ts
│   │   ├── jobs.api.ts
│   │   └── audit.api.ts
│   │
│   ├── features/                             # React Query hooks wrapping api/*
│   │   ├── auth/hooks/{useCurrentUser,useLogin,useLogout}.ts
│   │   ├── constructions/hooks/{useConstructions,useConstruction,useCreateConstruction}.ts
│   │   ├── uploads/hooks/{useUploadFile}.ts                    # progress %, retry
│   │   ├── imports/hooks/{useCreateImport,useImport,useConfirmImport}.ts
│   │   ├── models/hooks/{useModelVersions,useActivateModel,useJobStatus}.ts
│   │   ├── viewer/hooks/{useTimeline,useElementDetail,useStatusAt}.ts  # useStatusAt = segment lookup only
│   │   ├── tasks/hooks/{useTasks}.ts
│   │   ├── dashboard/hooks/{useDashboard,useQuickSightEmbed}.ts
│   │   └── admin/hooks/{useUsers,useAuditLog}.ts
│   │
│   ├── components/
│   │   ├── ui/                               # shadcn/ui primitives, dumb components
│   │   ├── viewer/
│   │   │   ├── BimViewer.tsx                 # Canvas, camera, controls (client only)
│   │   │   ├── ModelScene.tsx                # loads GLB, indexes meshes by GlobalId
│   │   │   ├── useColorize.ts                # applies status colors / transparency
│   │   │   ├── usePicking.ts                 # raycast click/hover → GlobalId
│   │   │   ├── StatusLegend.tsx
│   │   │   ├── TimelineSlider.tsx
│   │   │   └── LevelFilter.tsx               # show/hide floors
│   │   ├── panels/
│   │   │   ├── ElementDetailsPanel.tsx
│   │   │   ├── ProgressHistory.tsx
│   │   │   └── TaskListPanel.tsx
│   │   ├── uploads/{FileDropzone,ImportPreview,ImportErrorsTable}.tsx
│   │   ├── dashboard/{KpiCards,ProgressByLevelChart,DelayChart,QuickSightFrame}.tsx
│   │   └── layout/{TopBar,UserMenu,ConstructionNav}.tsx
│   │
│   ├── lib/
│   │   ├── queryClient.ts
│   │   ├── config.ts                         # reads NEXT_PUBLIC_* once
│   │   ├── dates.ts
│   │   └── constants.ts                      # status order, default colors (display only)
│   ├── hooks/                                # generic hooks (useDebounce, useMediaQuery)
│   ├── store/viewerStore.ts                  # Zustand: selectedGlobalId, asOfDate, visibleLevels
│   ├── types/                                # TS types mirroring backend Pydantic schemas
│   │   ├── api.types.ts                      # envelope, ApiError
│   │   ├── auth.types.ts
│   │   ├── constructions.types.ts
│   │   ├── imports.types.ts
│   │   ├── models.types.ts
│   │   └── status.types.ts
│   └── styles/globals.css
├── public/
├── Dockerfile
├── next.config.ts                            # rewrites /api/v1/* → backend in local
├── package.json
├── .env.example
├── .env.local
├── .env.development
└── .env.production
```

No Next.js server API routes: the browser calls FastAPI through the same origin (`/api/v1`). Locally a Next.js rewrite forwards it; on AWS the load balancer/Nginx routes `/api/*` to FastAPI. Same origin means no CORS problems and the httpOnly cookie works.

### 12.3 Main view behavior

- Left: task list (filter by status/level); center: 3D; right: details panel; bottom: timeline slider (project start → end, "Today" button) and legend.
- Hover highlights; click selects (outline) and opens the panel; click on empty space clears.
- Clicking a task highlights all its elements and frames the camera on them.
- Level filter to hide upper floors.
- Not-started elements translucent; completed solid; unlinked light grey.

---

## 13. Data model

All primary keys are Snowflake `BIGINT` (`core/ids.py`). All tables have `created_at`, `updated_at` (UTC).

| Table | Main columns | Constraints / notes |
|---|---|---|
| `users` | email, password_hash, role (`admin`/`viewer`), is_active, failed_attempts, locked_until, last_login_at | email unique, stored lowercase |
| `sessions` | user_id, jti, expires_at, revoked_at | enables logout/revocation of JWTs |
| `constructions` | code, name, location, status (`draft`/`processing`/`ready`/`archived`), stall_days, late_start_enabled, colors (JSONB), msp_task_code_field, active_model_version_id, created_by | code unique, `^[a-z0-9][a-z0-9-_]{1,49}$` |
| `uploads` | construction_id, kind (`ifc`/`schedule`/`progress`), storage_key, original_name, size_bytes, sha256, status, uploaded_by | |
| `model_versions` | construction_id, version_no, upload_id, status (`processing`/`ready`/`failed`), glb_key, elements_key, schema (IFC2X3/IFC4), element_count, error, diff (JSONB) | unique (construction_id, version_no) |
| `elements` | model_version_id, global_id, ifc_class, name, level, tag, properties (JSONB) | unique (model_version_id, global_id) |
| `element_task_codes` | element_id, construction_id, task_code | index (construction_id, task_code) |
| `manual_task_links` | construction_id, global_id, task_code, created_by | fallback (Phase 4) |
| `tasks` | construction_id, task_code, task_name, wbs, planned_start, planned_end, baseline_start, baseline_end, planned_cost, contractor, in_current_schedule, created_import_id, updated_import_id | unique (construction_id, task_code) |
| `progress_reports` | construction_id, task_id, report_date, percent_complete, actual_start, actual_end, actual_cost, remarks, reported_by, import_id | unique (task_id, report_date) |
| `imports` | construction_id, kind (`schedule`/`progress`), upload_id, format (`csv`/`msp_xml`/`p6_xer`), status (`preview`/`confirmed`/`discarded`/`failed`), counts (JSONB), errors (JSONB), warnings (JSONB), confirmed_by, confirmed_at | |
| `jobs` | type, payload (JSONB), status (`queued`/`running`/`done`/`failed`), attempts, run_after, error, construction_id | index (status, run_after) |
| `audit_log` | user_id, action, entity, entity_id, before (JSONB), after (JSONB), ip | append-only |

Element status is never stored; it is computed (section 8). On AWS, `export_analytics` writes the daily status per element/task to Parquet only.

---

## 14. Environments and configuration

### 14.1 Environments

| | `local` | `dev` | `production` |
|---|---|---|---|
| Purpose | Developer machine, testing with sample data | AWS test environment | Live |
| Storage | `local` (`./data`) | `s3` | `s3` |
| Queue / worker | `local` runner in Docker | `sqs` → Lambda | `sqs` → Lambda / ECS |
| Database | Postgres in Docker Compose | RDS (small) | RDS (Multi-AZ, backups) |
| Analytics | `builtin` | `builtin` or `quicksight` | `quicksight` (or builtin) |
| Email | MailHog (local SMTP) or log | SES sandbox | SES |
| Logs | pretty console, DEBUG | JSON, INFO → CloudWatch | JSON, INFO → CloudWatch |
| Error details in responses | stack trace | message only | message only |
| Cookies | `Secure=false` (http) | `Secure=true` | `Secure=true` |
| CORS | `http://localhost:3000` | dev domain | production domain |
| API docs `/docs` | on | on (admin only) | off |

### 14.2 Backend env files

`APP_ENV` selects the file: `.env.local`, `.env.dev`, `.env.production`. Only `.env.example` is committed. On AWS, secrets (`DATABASE_URL` password, `JWT_SECRET`) come from **SSM Parameter Store / Secrets Manager**, loaded at start-up by the instance role, not from files.

```
# --- general ---
APP_ENV=local                         # local | dev | production
LOG_LEVEL=DEBUG
LOG_FORMAT=console                    # console | json
API_DOCS_ENABLED=true
CORS_ORIGINS=http://localhost:3000

# --- database ---
DATABASE_URL=postgresql+psycopg://bim:bim@localhost:5432/bim4d

# --- auth ---
JWT_SECRET=change-me                  # long random string; Secrets Manager on AWS
JWT_EXPIRE_MINUTES=480
COOKIE_SECURE=false
LOGIN_MAX_ATTEMPTS=5
LOGIN_LOCK_MINUTES=15
ADMIN_EMAIL=                          # used only by `cli seed-admin`
ADMIN_PASSWORD=                       # used only by `cli seed-admin`; only the hash is stored

# --- drivers ---
STORAGE_DRIVER=local                  # local | s3
QUEUE_DRIVER=local                    # local | sqs
ANALYTICS_DRIVER=builtin              # builtin | quicksight
EMAIL_DRIVER=log                      # log | smtp | ses

# --- local drivers ---
LOCAL_DATA_DIR=./data
WORKER_POLL_SECONDS=3
SMTP_HOST=localhost
SMTP_PORT=1025

# --- aws (no access keys: IAM role) ---
AWS_REGION=ap-south-1
S3_BUCKET=
SQS_QUEUE_URL=
WORKER_RUNTIME=lambda                 # lambda | ecs
SES_FROM_EMAIL=
QUICKSIGHT_ACCOUNT_ID=
QUICKSIGHT_DASHBOARD_ID=
QUICKSIGHT_DATASET_IDS=
QUICKSIGHT_EMBED_MODE=anonymous       # anonymous | registered
QUICKSIGHT_NAMESPACE=default

# --- limits / rules ---
MAX_IFC_MB=500
MAX_SCHEDULE_MB=20
MAX_PROGRESS_MB=20
DEFAULT_STALL_DAYS=7
```

### 14.3 Frontend env files

```
NEXT_PUBLIC_APP_NAME=4D BIM Dashboard
NEXT_PUBLIC_API_BASE_URL=/api/v1      # same origin in all environments
BACKEND_INTERNAL_URL=http://localhost:8000   # local rewrite target only
```

### 14.4 Local setup (target developer experience)

1. `docker compose up -d --build` → postgres, redis, backend, worker, frontend (project `4d-bim`).
2. The backend container runs `alembic upgrade head`, `seed-admin` and `seed-folder` on start; the worker processes the IFC.
3. Open http://localhost:3000 (see `README.md`).

---

## 15. AWS deployment

### 15.1 Services

| Service | Use |
|---|---|
| **EC2** (behind an **ALB** with an ACM certificate) | Runs frontend and backend containers (Docker Compose or two systemd services). ALB routes `/api/*` → FastAPI, everything else → Next.js. Later can move to ECS. |
| **S3** | One private bucket, layout from section 4. Block Public Access on, SSE-S3 encryption, versioning on. CORS rule for browser PUT uploads from our domain. |
| **CloudFront** (recommended) | Serves GLB files fast with signed URLs. |
| **SQS** + DLQ | Job queue |
| **Lambda** (container image) / **ECS Fargate** | Worker |
| **ECR** | Docker images |
| **RDS PostgreSQL** | Database, private subnet, automated backups |
| **SSM Parameter Store / Secrets Manager** | `JWT_SECRET`, DB password |
| **SES** | Delay/stall alert emails |
| **EventBridge Scheduler** | Daily `export_analytics` + `send_alerts` (stall status changes with time even without uploads) |
| **Athena + Glue Data Catalog** | SQL over `_analytics/` Parquet |
| **QuickSight** | Dashboards, embedded |
| **CloudWatch** | Logs, metrics, alarms (5xx rate, DLQ depth, job failures) |
| **IAM** | Roles only, no access keys |

### 15.2 IAM roles (least privilege, scoped to our ARNs)

| Role | Attached to | Permissions |
|---|---|---|
| `bim4d-app-role` | EC2 instance profile | S3 `GetObject/PutObject/ListBucket` on the bucket; SQS `SendMessage`; SSM/Secrets read for our parameters; SES `SendEmail`; QuickSight `GenerateEmbedUrlForAnonymousUser` (or `...RegisteredUser`) on the dashboard; CloudWatch Logs write |
| `bim4d-worker-role` | Lambda / ECS task | S3 read/write on the bucket; SQS `ReceiveMessage/DeleteMessage/ChangeMessageVisibility`; Secrets read; QuickSight `CreateIngestion` on our datasets; CloudWatch Logs |
| QuickSight service role | QuickSight | S3 read on `_analytics/`, Athena query, Glue catalog read, Athena results bucket write |

The SDK (boto3) picks the role automatically. Moving to another account/region = change `AWS_REGION` and resource names; no code change.

### 15.3 QuickSight connection

**Data path**

1. `export_analytics` writes Parquet to `s3://<bucket>/_analytics/` partitioned by construction (and date for daily status).
2. Glue tables `bim4d.tasks`, `bim4d.elements`, `bim4d.status_daily` (created by IaC; partitions via partition projection, so no crawler needed).
3. QuickSight → data source **Athena** → datasets → import into **SPICE**.
4. After export the worker calls **`CreateIngestion`** for each dataset so dashboards refresh. SPICE has daily refresh limits; for more frequent updates the datasets can use Direct Query on Athena.

**Embedding path (works with our own login, no Cognito)**

1. User logged in to our site; backend checks access to the construction.
2. Backend (EC2 role) calls `GenerateEmbedUrlForAnonymousUser` with the dashboard ARN and a **session tag** `construction = construction1`. Row-level security on the dataset uses that tag, so each user only sees the construction they opened.
   - Alternative: `GenerateEmbedUrlForRegisteredUser` with one shared QuickSight reader user.
   - Choice depends on QuickSight pricing (anonymous embedding needs capacity/session pricing). To be confirmed before Phase 6.
3. Frontend renders it with `amazon-quicksight-embedding-sdk` (`embedDashboard`), and sets dashboard parameters (`asOfDate`, `globalId`) when the slider moves or an element is clicked.

**Role split**: QuickSight shows aggregates (progress by level, delays, cost variance, trends). The 3D colors and details panel always come from our API, so they work without QuickSight and in local mode. The `builtin` dashboard shows the same KPIs from `/dashboard`.

### 15.4 Infrastructure as code

AWS CDK (Python), in `infra/`, added in Phase 5. Stacks: network, data (RDS, S3), app (EC2/ALB), worker (SQS, Lambda/ECS), analytics (Glue, Athena), monitoring.

---

## 16. Security

- **Passwords** hashed with Argon2id (one-way, salted). Never encrypted, never logged. Minimum 8 characters.
- **Admin seed**: `cli seed-admin` reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` from env, creates the admin only if missing. Credentials are not in code or in the repository; change the initial password after first login. Use a strong, unique password in `dev` and `production`.
- **Session**: access JWT (HS256, `jti`, 15 min) + rotating refresh token (7 days, hashed in `refresh_tokens`, reuse detection) in `HttpOnly; Secure; SameSite=Strict` cookies; logout revokes the refresh family and deny-lists the access `jti` in Redis. Mutating requests also require the `Origin` header to match our domain (CSRF protection).
- **Login protection**: 5 failures → 15 min lock; rate limit per IP; same error message for wrong email or password.
- **Authorization** checked in the backend on every route (`require_role`); construction-scoped queries always filter by `construction_id`.
- **Uploads**: extension + content check (IFC starts with `ISO-10303-21;`, CSV must decode as UTF-8, XER starts with `ERMHDR`), size limits, random storage names (timestamp + sanitized original name), files never executed. XML parsed with external entities disabled.
- **CSV export** (error reports): values starting with `= + - @` are escaped (formula injection).
- **S3** private, presigned URLs short-lived (5–15 min); local file route requires login.
- **SQL** only through SQLAlchemy (parameterized).
- **Secrets** in Secrets Manager / SSM on AWS; env files git-ignored.
- **Headers**: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, CSP (allow QuickSight domain in `frame-src`).
- **Audit log** for logins, uploads, imports, confirms, deletes, settings changes.

---

## 17. Sample data (`data/construction1/`)

| File | Content |
|---|---|
| `ifc/model.ifc` | Public **Duplex** model (buildingSMART sample, Revit 2011 export, IFC2X3, 2.4 MB), two-storey duplex with foundation and roof. `4DBIM_Schedule.TaskCode` added to 157 elements, by storey + element type, exactly as an engineer would. |
| `schedule/schedule.csv` | 16 tasks (section 5.2 format), Aug 2026 → Feb 2027 |
| `progress/progress.csv` | 16 progress reports for 9 tasks (section 5.4 format) |

Original model: `scripts/sample_data/source/Duplex_A_20110907.ifc`. Regenerate with `python scripts/sample_data/build_sample.py`. Verified by opening the result with an independent IFC parser (web-ifc): 157 coded elements read back, all with GlobalIds.

Tasks and element counts:

| Code | Task | Elements | Expected status on **2026-11-18** (stall 7 days) |
|---|---|---|---|
| T-SITE-MOB | Site mobilisation | 0 (no 3D) | Completed on time |
| T-FDN-FTG | Foundation footings | 7 | Completed on time |
| T-FDN-WAL | Foundation walls | 7 | Completed 3 days late |
| T-L1-SLB | Level 1 slabs | 10 | Completed 5 days late |
| T-L1-WAL | Level 1 walls | 21 | Completed 2 days early |
| T-L1-BEM | Level 1 beams | 4 | In progress 65 %, on track |
| T-L1-STR | Level 1 stairs (flights, railings; the 2 stair parents have no own geometry) | 10 | **Delayed** 5 days, 60 % |
| T-L1-DRW | Level 1 doors and windows | 10 | **Stalled** 12 days, 40 % |
| T-L1-FIN | Level 1 finishes | 5 | Not started |
| T-L2-SLB | Level 2 slabs | 10 | In progress 35 % |
| T-L2-WAL | Level 2 walls | 25 | Not started |
| T-L2-BEM | Level 2 beams | 4 | Not started |
| T-L2-DRW | Level 2 doors and windows | 26 | Not started |
| T-L2-FIN | Level 2 finishes | 8 | Not started |
| T-RF-PAR | Roof parapet walls | 4 | Not started |
| T-RF-ROF | Roof structure and skylights (roof parent has no own geometry) | 3 | Not started |

Also covered: **61 furniture elements** have no code (they are not placed on a storey) and must appear in the match report as unlinked. Moving the slider back to **2026-10-06** should show the foundation green, Level 1 slabs blue (50 %), and everything else grey (not started). On **2026-11-10**, Level 2 slabs show pink (late start: planned 2026-11-09, first report 2026-11-13).

These expected results become the integration test cases.

---

## 18. Phases

| Phase | Deliverable | Env |
|---|---|---|
| 0 | Spike: Docker worker with IfcOpenShell; `model.ifc` → GLB with GlobalId node names; load in Three.js, click returns GlobalId | local |
| 1 | Repos skeleton (backend, frontend, compose), core (config, logging, errors, ids), DB + migrations, auth (seed-admin, login/logout), constructions CRUD, local storage + uploads, model processing via local worker | local |
| 2 | Schedule CSV + progress CSV import (preview/confirm), matching + match report, status engine + timeline, main view (colors, click details, slider, legend), `seed-folder` | local |
| 3 | Task list ↔ 3D sync, level filter, builtin dashboard, model versions/diff, settings page | local |
| 4 | MS Project XML + P6 XER parsers, manual links fallback, users admin, audit log UI, alerts (log/SMTP) | local |
| 5 | S3 / SQS / SES drivers, Lambda + ECS worker images, CDK, `dev` deployment on EC2 with IAM roles | dev |
| 6 | Parquet export, Glue/Athena, QuickSight datasets + dashboard + embedding + RLS | dev → production |
| 7 | Production hardening: backups, alarms, load test with a large IFC, go-live | production |

---

## 19. Risks and open items

| Item | Mitigation / decision needed |
|---|---|
| Engineers may not fill `TaskCode` consistently | One-page convention + Revit mapping file; match report after every upload; Bonsai/manual-link fallback |
| `GlobalId` changes between Revit exports | Revit keeps IFC GUIDs stable when "Store IFC GUID" export option is on; diff report flags changes |
| Large IFC (hundreds of MB) | ECS Fargate worker, Meshopt compression, later per-level GLB split |
| QuickSight pricing / embedding mode | Confirm before Phase 6; builtin dashboard works without it |
| IfcOpenShell blocked on Windows dev machine | Worker in Docker (Linux) |
| Viewer accounts | Design supports `viewer` role created by admin. **Confirm:** is the dashboard admin-only, viewer accounts, or a public read-only link? |
| Time zones | All dates are calendar dates of the site; `as_of` "today" uses construction time zone (default `Asia/Kolkata`, configurable) — **confirm** |
| AWS region | `ap-south-1` assumed in examples — **confirm** |
