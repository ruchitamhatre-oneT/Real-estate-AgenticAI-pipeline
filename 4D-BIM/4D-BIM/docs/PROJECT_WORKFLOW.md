# 4D BIM Construction Dashboard – Project Workflow

| | |
|---|---|
| Purpose | Show construction progress on the engineers' 3D model (4D = 3D + time) and report it in Amazon QuickSight |
| Audience | Project team, managers, site/planning team, BIM engineers |
| Related | `AWS_SETUP_GUIDE.md` (deployment), `../architecture.md` (full technical design), sample files in `../data/construction1/` |

---

## 1. In one paragraph

The BIM engineer exports the building model as an **IFC** file in which every element carries a **task code**. The planner provides the **schedule** (task list with planned dates) using the **same task codes**. The admin uploads both files to our website. The system reads the IFC, builds a lightweight web 3D model, and links every element to its schedule task by the task code. The admin then uploads **progress** files (% complete per task and date) whenever the site reports progress. The website colors every element by its status (completed, in progress, delayed, stalled, not started), lets users move a **timeline slider** to see the building on any date, and shows details when an element is clicked. The same data is exported to **Amazon QuickSight** for management reporting (charts, KPIs, schedule and delayed activities), embedded in the website.

---

## 2. Who does what

| Role | Responsibility | Tools |
|---|---|---|
| BIM engineer | Models the building, adds `TaskCode` to elements, exports IFC | Revit / ArchiCAD / Tekla |
| Planner | Maintains the schedule with the same task codes | Excel/CSV, MS Project, Primavera P6 |
| Site engineer | Reports % complete per task | Progress CSV (template) |
| **Admin** (website) | Creates constructions, uploads IFC / schedule / progress, reviews previews, fixes links, manages users | Website |
| **Viewer** (website) | Views 3D progress, schedule, dashboard (read only) | Website |
| Management | Reads reports | QuickSight dashboard inside the website |

---

## 3. End-to-end flow

```mermaid
flowchart TD
  subgraph Prepare["1. Prepare files (outside the website)"]
    E[BIM engineer: IFC model<br/>each element has TaskCode] 
    P[Planner: schedule.csv / .xml / .xer<br/>task_code + planned dates]
    S[Site: progress.csv<br/>task_code + date + %]
  end

  subgraph Web["2. Website (admin)"]
    C[Create construction] --> U1[Upload IFC]
    U1 --> U2[Upload schedule → preview → confirm]
    U2 --> U3[Upload progress → preview → confirm<br/>now or later, repeatedly]
  end

  subgraph System["3. System (automatic)"]
    W[Worker reads IFC with IfcOpenShell<br/>→ web 3D model GLB + element list]
    M[Match element TaskCode = schedule task_code]
    R[Status rules per task and date]
  end

  subgraph Show["4. Results"]
    V[4D viewer: colored 3D, timeline, click details]
    G["Schedule (Gantt) + built-in dashboard"]
    Q[QuickSight dashboard: KPIs, charts, delays]
  end

  E --> U1
  P --> U2
  S --> U3
  U1 --> W --> M
  U2 --> M
  U3 --> R
  M --> R --> V
  R --> G
  R -->|daily + after each import| Q
```

Step by step:

1. **Create construction** – the admin enters a code (e.g. `construction1`, used as the folder name), name, location and the "stalled after N days" rule.
2. **Upload IFC (required)** – the file is stored, a background job converts it to a web 3D model. A construction can have many model versions; the newest processed one is active.
3. **Upload schedule (required)** – the system validates every row and shows a preview (tasks to create / update, errors). Nothing is saved until the admin confirms, and only if there are no errors.
4. **Upload progress (optional at start, then regularly)** – same preview and confirm. Every report is kept as history.
5. **View** – everyone with an account sees the 4D viewer, schedule and dashboard.
6. **Report** – the data is exported to QuickSight; managers see the QuickSight dashboard in the website.

---

## 4. The three input files and their templates

### 4.1 IFC model – "each element carries a unique task code"

IFC (Industry Foundation Classes) is the open file format that Revit, ArchiCAD, Tekla and others export. It contains the 3D shapes and the data of every element, including a permanent unique ID (`GlobalId`).

**Rule:** every element that belongs to a schedule task gets that task's code in the property

```
Property set : 4DBIM_Schedule
Property     : TaskCode          (text)
Example      : T-L1-WAL
```

- The **task code is the link** between the 3D model and the schedule. It must be written exactly the same in both (spaces and upper/lower case are ignored).
- Codes are unique per task inside one construction: letters, digits, `-`, `_`, `.`; max 50 characters. Recommended pattern: `T-<level>-<work>` (e.g. `T-FDN-FTG`, `T-L2-SLB`, `T-RF-ROF`).
- One element in several tasks: `T-L1-SLB-FW;T-L1-SLB-RB`.
- Parts of an assembly (stair flights, roof slabs) inherit the code of the parent if they have none.
- Elements without a code are shown light grey ("No schedule link") and listed on the *Task linking* page; the admin can assign a task to them by clicking them in 3D.

How the engineer adds it in **Revit**:
1. Create a Shared Parameter `TaskCode` (Text) for the needed categories.
2. Fill it per element, in bulk with a Revit schedule view, Excel round-trip, or Dynamo.
3. Export IFC → *Modify setup* → *Property Sets* → tick *Export user defined property sets* and select this mapping file (tab separated):

```
PropertySet:	4DBIM_Schedule	I	IfcElement
	TaskCode	Text	TaskCode
```

ArchiCAD (Properties + IFC Translator mapping) and Tekla (user-defined attributes) support the same. For an IFC that already exists, the free tool Bonsai can add the property.

### 4.2 Schedule template (`schedule.csv`)

The full task list. Re-upload the whole list whenever the plan changes.

| Column | Required | Format | Example |
|---|---|---|---|
| `task_code` | yes | unique in file | `T-L1-WAL` |
| `task_name` | yes | text | `Level 1 walls` |
| `wbs` | no | text | `3.2` |
| `planned_start` | yes | `YYYY-MM-DD` | `2026-10-12` |
| `planned_end` | yes | `YYYY-MM-DD`, not before start | `2026-10-30` |
| `planned_cost` | no | number | `61000` |
| `contractor` | no | text | `XYZ Masonry` |

```csv
task_code,task_name,wbs,planned_start,planned_end,planned_cost,contractor
T-FDN-FTG,Foundation footings,2.1,2026-08-17,2026-09-04,42000,ABC Civil Works
T-L1-WAL,Level 1 walls,3.2,2026-10-12,2026-10-30,61000,XYZ Masonry
```

Also accepted: **MS Project XML** (task code from custom field `Text1` or the field with alias `TaskCode`) and **Primavera P6 XER** (Activity ID = task code). Both are converted to the same rows.

What happens on re-upload:

| Case | Result |
|---|---|
| Code already exists | Updated (name, dates, cost, contractor). The **first planned dates are kept as baseline** to compare "original vs current plan". |
| New code | Created |
| Code missing from the new file | Kept with its history, marked "not in current schedule" |

### 4.3 Progress template (`progress.csv`)

One row per task per report date. Upload as often as needed (daily, weekly).

| Column | Required | Format | Example |
|---|---|---|---|
| `task_code` | yes | must exist in the schedule | `T-L1-BEM` |
| `report_date` | yes | `YYYY-MM-DD`, not in the future | `2026-11-17` |
| `percent_complete` | yes | 0–100 | `65` |
| `actual_start` | no | `YYYY-MM-DD` | `2026-10-26` |
| `actual_end` | no | `YYYY-MM-DD` (when 100 %) | |
| `actual_cost` | no | number, cumulative | `15500` |
| `remarks` | no | text | `Steel delivery received` |
| `reported_by` | no | text | `site.engineer@example.com` |

```csv
task_code,report_date,percent_complete,actual_start,actual_end,actual_cost,remarks,reported_by
T-L1-BEM,2026-11-06,30,2026-10-26,,7000,,site.engineer@example.com
T-L1-BEM,2026-11-17,65,2026-10-26,,15500,Steel delivery received,site.engineer@example.com
```

What happens on upload: new date → added to history; same task and date with different values → corrected (old values kept in the audit log); a task code not in the schedule → error, file not applied.

Templates can be downloaded on the **Uploads** page. Size limits are configurable (`MAX_IFC_MB`, `MAX_SCHEDULE_MB`, `MAX_PROGRESS_MB`).

---

## 5. How the 4D model is made

"4D" = the 3D model + the schedule's time dimension. We do not author 3D; we combine the engineer's IFC with the schedule and progress.

```mermaid
flowchart LR
  IFC[model.ifc] -->|IfcOpenShell| X[Read elements:<br/>GlobalId, type, floor,<br/>properties, TaskCode]
  IFC -->|IfcOpenShell geometry| T[Triangulate shapes]
  T -->|GLB writer| GLB[model.glb<br/>one node per element,<br/>name = GlobalId]
  X --> DB[(Database: elements + task codes)]
  SCH[schedule] --> DB2[(tasks)]
  PRG[progress] --> DB3[(progress history)]
  DB & DB2 & DB3 --> ENG[Status rules]
  ENG --> TL[Status timeline per task / element]
  GLB --> VIEW[Browser 3D viewer]
  TL --> VIEW
```

1. **Read the IFC** (worker, Python **IfcOpenShell**): for every element its `GlobalId`, IFC class, name, type, floor (storey), Tag, all property sets and the `TaskCode`.
2. **Build the web 3D model**: IfcOpenShell triangulates every element; our writer produces a **GLB** (glTF binary) file where each element is one node named by its `GlobalId`. The model is centred and turned to "Y-up" for the browser. Original IFC colors are kept.
3. **Link** elements to tasks: `element.TaskCode = task.task_code` (exact match, per construction). No separate mapping file.
4. **Status rules** (one place in the backend) decide each task's status on any date from planned dates and progress history.
5. **Timeline**: the backend sends, per task and per element group, the dates on which the status changes. The browser looks up the status for the slider date instantly, so moving the slider is smooth.
6. **Viewer** (Three.js): loads the GLB, paints every element with its status color, hides / ghosts future work, and shows details on click.

### 5.1 Status rules and colors

`P` = % from the latest report on or before the chosen date.

| Status | Rule | Color |
|---|---|---|
| Completed | P = 100 % | Green |
| Stalled | 0 < P < 100 and no % increase for more than *N* days (default 7) | Orange |
| Delayed | P < 100 and date > planned finish | Red |
| Late start | P = 0 and date > planned start | Pink |
| In progress | P > 0 | Blue |
| Not started | P = 0 and date ≤ planned start | Grey / transparent |
| No schedule link | element has no matching task code | Light grey |

Texts shown with them, for example: *"Completed on 14 Oct 2026, 5 days late"*, *"Delayed by 5 days, 60 % complete"*, *"No progress for 12 days"*, *"65 % complete, 9 days left"*. An element with several tasks shows the most critical status and the weighted %.

### 5.2 What the user sees

| Page | Content |
|---|---|
| Constructions | Cards with % complete vs planned and task status counts |
| 4D Viewer | Task list · 3D model colored by status · details panel (task, dates, %, delay, cost, history with source file, IFC properties) · timeline slider with play · floor filter · legend |
| Schedule | Gantt: planned bar, % fill colored by status, actual dates, original plan line, today line |
| Dashboard | Built-in KPIs and charts (S-curve, status split, floors) **or** the embedded QuickSight dashboard |
| Uploads (admin) | Upload IFC / schedule / progress, model versions, **upload history with versions and download** |
| Task linking (admin) | Linked / unlinked elements, unknown codes with suggestions, tasks without elements |
| Settings / Users / Audit log (admin) | Rules, accounts (admin / viewer), every action logged |

---

## 6. Updating over time

| Event | Admin action | Result |
|---|---|---|
| Site reports progress | Upload a new progress CSV | New history rows; colors and reports update |
| Plan changes | Upload the full schedule again | Tasks updated / created; baseline kept |
| Design changes | Upload a new IFC | New model version (v2…) processed in the background, becomes active; changed / removed GlobalIds are reported; old versions stay available |
| An element has no code | Select it in 3D → *Assign task* | Manual link, kept for future model versions |

Every uploaded file is kept unchanged (timestamped name) and listed in the **upload history** as v1, v2, … with uploader, time, result and download link. Each progress report records which file it came from.

---

## 7. Where data is stored

| What | Where (local) | Where (AWS) |
|---|---|---|
| Uploaded files (IFC, schedule, progress) | `data/<construction>/ifc|schedule|progress/` | S3 bucket, same folder layout |
| Generated 3D model and element list | `data/<construction>/processed/v<n>/` | S3 |
| Users, constructions, tasks, progress history, elements, imports, jobs, audit log | PostgreSQL (Docker) | Amazon RDS PostgreSQL |
| Rate limits, logged-out tokens | Redis (Docker) | ElastiCache Redis |
| Reporting snapshots (Parquet) | – | S3 `_analytics/` → Athena → QuickSight |

```
<construction-code>/
  ifc/        20261118T101500Z_model.ifc ...
  schedule/   20261125T090000Z_schedule.csv ...
  progress/   20261120T170000Z_progress.csv ...
  processed/  v1/model.glb, v1/elements.json
_analytics/   tasks/ elements/ status_daily/   (Parquet for QuickSight)
```

The **same code** runs locally and on AWS; one setting in `.env` switches local folder ↔ S3, database queue ↔ SQS, built-in charts ↔ QuickSight.

---

## 8. Reporting with Amazon QuickSight (instead of Power BI)

**Why QuickSight:** it is an AWS service in the same account and region as the website, reads our S3 data through Athena without extra gateways, refreshes through an API call, is embedded in our website without separate user licences per viewer (anonymous embedding), and access is controlled by our own login plus row-level security. Power BI would need a separate Microsoft tenant, gateway and licences.

### 8.1 What the QuickSight dashboard shows

- KPIs: % complete vs planned, schedule variance, tasks completed / delayed / stalled, planned vs earned vs actual cost (SPI, CPI)
- S-curve (planned vs actual % over time)
- Progress by floor and by contractor
- **Schedule** table / Gantt-style visual with planned vs actual dates
- **Delayed and stalled activities** list with days late, contractor and last remark
- Trend of delayed activities over time (from daily snapshots)

### 8.2 How QuickSight connects to our site

```mermaid
flowchart LR
  subgraph Site["Our website (EC2)"]
    API[FastAPI backend]
    FE[Next.js page: Dashboard → QuickSight]
  end
  DB[(RDS PostgreSQL)] --> API
  API -->|1. export job: Parquet| S3[(S3 _analytics/)]
  S3 --> GLUE[Glue Data Catalog tables]
  GLUE --> ATH[Athena]
  ATH --> QS[QuickSight datasets SPICE]
  API -->|2. CreateIngestion = refresh| QS
  FE -->|3. ask for embed URL| API
  API -->|4. GenerateEmbedUrl + tag construction| QS
  QS -->|5. short-lived URL| FE
  FE -->|6. iframe via Embedding SDK| QS
```

**Data sync (database → QuickSight)**

1. After every confirmed schedule / progress import, after every new model version, and once per day (because statuses such as "stalled" change with the date), an **export job** runs.
2. The job applies the same status rules as the website and writes three Parquet tables to S3: `tasks` (current status per task), `elements` (element ↔ task, floor) and `status_daily` (status per element per day, building history).
3. The **Glue Data Catalog** describes these files as tables; **Athena** queries them with SQL.
4. QuickSight datasets read Athena and are stored in **SPICE** (fast in-memory engine).
5. The job calls QuickSight **`CreateIngestion`**, so the dashboard refreshes within minutes. No manual work in QuickSight.

**Showing it in the site**

1. The user is signed in to our website (admin or viewer).
2. When the user opens *Dashboard → QuickSight*, the backend (using its AWS IAM role, no keys) calls **`GenerateEmbedUrlForAnonymousUser`** with the session tag `construction = <code>`.
3. QuickSight returns a short-lived URL; the page shows it in an iframe with the **QuickSight Embedding SDK**.
4. **Row-level security** on the datasets uses that tag, so a user only sees the construction they opened.
5. The date chosen on our page is passed to the dashboard parameter `asOfDate`.

The 3D viewer, details panel and Gantt always come from our own API (fast, works without QuickSight); QuickSight is the reporting layer.

---

## 9. Technology stack

| Layer | Technology | Used for |
|---|---|---|
| Frontend | Next.js (React, TypeScript), Tailwind CSS | Pages, forms, layout |
| 3D | Three.js + React Three Fiber | Loading GLB, coloring, picking, camera |
| Data fetching / state | TanStack Query, Zustand | API calls, caching, viewer state |
| Charts | Recharts; QuickSight Embedding SDK | Built-in dashboard; QuickSight iframe |
| Backend API | Python FastAPI, Pydantic | REST API, validation, auth |
| Database | PostgreSQL + SQLAlchemy + Alembic | All structured data, migrations |
| Cache | Redis | Rate limiting, logged-out tokens |
| IFC processing | IfcOpenShell + NumPy + own GLB writer | IFC → elements + web 3D model |
| Schedule parsing | Python csv, lxml (MS Project XML), XER parser | CSV / XML / XER → tasks |
| Reporting export | PyArrow (Parquet) | Snapshots for Athena / QuickSight |
| Auth | Argon2id passwords, JWT access token (15 min) + rotating refresh token (7 days), httpOnly cookies | Login, roles admin / viewer |
| Logging | structlog (JSON) | Request / job logs with request IDs |
| Local runtime | Docker Compose (project `4d-bim`) | postgres, redis, backend, worker, frontend |
| AWS | EC2, ALB, S3, RDS, ElastiCache, SQS, Lambda (container), ECR, Glue Data Catalog, Athena, QuickSight, EventBridge, Secrets Manager / SSM, CloudWatch, IAM | See `AWS_SETUP_GUIDE.md` |

---

## 10. Security in short

- Own login; passwords stored only as Argon2id hashes; accounts lock after 5 failed attempts.
- Two roles: **admin** (all actions) and **viewer** (read only), checked on every API call.
- Session cookies are httpOnly; refresh tokens rotate and a stolen old token ends the session.
- Files are private (S3 Block Public Access); the browser gets short-lived signed URLs.
- No AWS keys in code or config: EC2 / Lambda use IAM roles.
- Every upload, import, correction, link and user change is written to the audit log.

---

## 11. Sample package (to try it)

| File | Content |
|---|---|
| `data/construction1/ifc/model.ifc` | Public "Duplex" model (Revit export, IFC2X3) with `4DBIM_Schedule.TaskCode` added to 157 elements |
| `data/construction1/schedule/schedule.csv` | 16 tasks, Aug 2026 – Feb 2027 |
| `data/construction1/progress/progress.csv` | 16 progress reports for 9 tasks |

On 18 Nov 2026 the sample shows every status: completed on time / late / early, in progress, delayed (stairs, 5 days), stalled (doors and windows, 12 days), not started, a task without 3D elements and 61 unlinked furniture elements.

---

## 12. Glossary

| Term | Meaning |
|---|---|
| IFC | Open BIM file format exported by Revit and others |
| GlobalId | Permanent unique ID of an IFC element |
| TaskCode | Our property on each IFC element that names its schedule task |
| GLB | Binary glTF, the 3D format browsers load fast |
| 4D | 3D model + time (schedule and progress) |
| Baseline | First planned dates of a task, kept when the plan changes |
| SPICE | QuickSight's in-memory data store |
| RLS | Row-level security: a user only sees rows they are allowed to |
