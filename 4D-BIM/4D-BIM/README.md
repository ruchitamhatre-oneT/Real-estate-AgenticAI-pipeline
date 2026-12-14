# 4D BIM Construction Dashboard

Shows construction progress on an IFC building model: every component is colored by its schedule status, a timeline slider replays the build, and clicking a component shows its task, dates, % complete, delay and history.

- Frontend: Next.js + React Three Fiber (`frontend/`)
- Backend + worker: Python FastAPI + IfcOpenShell (`backend/`)
- Full design: [architecture.md](architecture.md)

## Run locally (Docker)

Requirements: Docker Desktop.

```powershell
docker compose up -d --build
```

Open **http://localhost:3000**.

| Account | Email | Password | Can |
|---|---|---|---|
| Admin | `admin@oneture.com` | `Admin@098` | everything (create, upload, import, assign tasks, users) |
| Viewer | `viewer@oneture.com` | `Viewer@098` | view only |

These come from `backend/.env.local` (local only). Change them before any shared deployment.

Containers (project `4d-bim`):

| Service | Port | Purpose |
|---|---|---|
| frontend | 3000 | Next.js UI; forwards `/api/v1/*` to the backend |
| backend | 8000 | FastAPI (`/api/docs` for the API docs locally) |
| worker | – | Processes IFC → GLB + elements (polls the jobs table) |
| postgres | 5432 | Database (volume `pgdata`) |
| redis | 6379 | Rate limits, revoked tokens |

On first start the backend runs migrations, creates the two users and imports every folder in `data/` (`seed-folder`). The sample `data/construction1` is processed by the worker within a few seconds.

Useful commands:

```powershell
docker compose logs -f backend worker          # logs
docker compose exec backend python -m app.cli seed-folder   # import new data/<folder> constructions
docker compose down                            # stop (keeps data)
docker compose down -v                         # stop and delete database + redis volumes
```

## Data folders

```
data/<construction-code>/
  construction.json        optional: name, location, description, stall_days
  ifc/        *.ifc        required (latest file is used when seeding)
  schedule/   *.csv|.xml|.xer   required (latest file is used)
  progress/   *.csv        optional (all files imported in order)
  processed/  v1/model.glb, elements.json   written by the worker
```

Uploads made in the UI are stored in the same folders with a timestamp prefix. With `STORAGE_DRIVER=s3` the same layout is used in the S3 bucket.

### File formats

Schedule CSV: `task_code, task_name, planned_start, planned_end` (+ optional `wbs, planned_cost, contractor`).
Progress CSV: `task_code, report_date, percent_complete` (+ optional `actual_start, actual_end, actual_cost, remarks, reported_by`).
Dates are `YYYY-MM-DD`. Templates can be downloaded on the Uploads page.
Size limits: `MAX_IFC_MB`, `MAX_SCHEDULE_MB`, `MAX_PROGRESS_MB` in `backend/.env.*`.

The Uploads page keeps the full history: every IFC / schedule / progress file as v1, v2, … with uploader, time, result and a download link to the original file.

IFC elements are linked to tasks by the property **`4DBIM_Schedule.TaskCode`** (same value as `task_code`). See architecture.md §1.2–1.3 for how to add it in Revit.

### Sample data

`data/construction1` is the public Duplex model with task codes added by `scripts/sample_data/build_sample.py`. Expected statuses on 18 Nov 2026 are listed in architecture.md §17.

## Environments

| File | Use |
|---|---|
| `backend/.env.local` | docker compose (local drivers, console logs) |
| `backend/.env.dev` | AWS dev (S3, SQS, JSON logs) – fill secrets from SSM/Secrets Manager |
| `backend/.env.production` | AWS production |
| `backend/.env.example` | all settings with comments |

`APP_TIMEZONE` (default `Asia/Kolkata`) defines "today". On AWS only `AWS_REGION` (default `ap-south-1`) and resource names are configured; credentials come from the IAM role.

## Public demo (no login)

`demo/` contains a static, read-only copy of the 4D Viewer, Schedule and Dashboard for `construction1`, to share as a link with clients. See [demo/README.md](demo/README.md).

## QuickSight datasets and integration

`quicksight/` contains six CSV datasets built from the demo snapshot and a step-by-step guide to build the QuickSight dashboard (KPIs, S-curve, floors, delays) with the 4D viewer embedded in it. See [quicksight/QUICKSIGHT_INTEGRATION_GUIDE.md](quicksight/QUICKSIGHT_INTEGRATION_GUIDE.md).

## Development without Docker for the frontend

```powershell
cd frontend
npm install
npm run dev        # http://localhost:3000, uses BACKEND_INTERNAL_URL=http://localhost:8000
npm run typecheck
```

The worker needs Linux (IfcOpenShell), so keep it in Docker.
