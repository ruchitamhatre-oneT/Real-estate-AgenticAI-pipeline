# 4D BIM viewer inside the dashboard

The 3D/4D viewer from the colleague's `4D-BIM/demo/web` app now runs inside this app, on the project page
(`/projects/<id>?view=4d`). It reads the same lakehouse gold views as the dashboard, so both show one dataset.
The Netlify site and the iframe are no longer used.

## Data flow

```
4D source (schedule, progress, IFC)            -> raw S3 -> bronze -> silver -> gold (con_4d_*)
                                                                                  |
                     lib/bim4d.ts (server, Athena, filtered by construction)  <---+
                                |
                     /api/4d/<construction>/{construction,timeline,tasks,tasks/<code>,elements/<gid>}
                                |
       bim4d/ (viewer UI, browser)  +  model package /models/<construction>/v<N>/{model.glb,elements.json}
```

| Viewer needs | Comes from |
|---|---|
| Status and % of every task on every day (time slider, 3D colours) | `gold.con_4d_task_status_daily` |
| Task list, planned dates, cost | `gold.con_4d_task_status` |
| Element to task links, levels | `gold.con_4d_element_status` |
| Progress history, remarks, actual start/end | `gold.con_4d_progress_history` (optional; fallback without it) |
| Geometry, IFC properties | model package (`public/models/...` or S3/CloudFront) |

Statuses are not recomputed in the app. `lib/bim4d.ts` reads them from `con_4d_task_status_daily` and only
derives display fields (sentences, day counts) with the same rules as the backend's `status/engine.py` and `texts.py`.

## Checked against the backend snapshot (2026-12-14)

- Task status and %: 0 differences over 3,440 task-days. Element status: 0 differences over 215 elements x 215 days.
- Full task state (17 fields incl. sentences and dates), with progress history: 0 differences over 58,480 values.
  Without `con_4d_progress_history`, actual start dates and remarks fall back to estimates for dates before the snapshot.

## Files

- `bim4d/` viewer UI (Tailwind scoped to `.bim4d`, no global reset). `bim4d/api/status.api.ts` is the only data entry point.
- `lib/bim4d.ts` server data layer, `app/api/4d/...` routes, `lib/fourd.ts` project to construction map.
- `public/models/construction1/v1/` model package for the one model we have.

## Connecting models to real projects (replacing the P01 placeholder)

Today `construction1` is a sample duplex with its own 16-task schedule. It is shown on P01, but its schedule is not
P01's. A real link needs the 4D schedule to BE the project's schedule.

What the lakehouse has per project (checked 2026-12-14): `silver.con_activities` has 9 phase activities per project
(Design, Procurement, Mobilization, Substructure, Superstructure, MEP, Finishes, Testing & Commissioning, Handover),
one snapshot (`data_date` 2026-10-31), and every activity of a project carries the same `actual_pct_complete`.
`con_progress_monthly` has project-level monthly history only.

Steps per project (pick 2 or 3 to start, e.g. P03 residential, P04 commercial, P09 healthcare):

1. **Code = project id.** Use `P03` etc. as the `construction` code everywhere. No mapping table is needed.
2. **3D model.** Get an IFC per project (design team, or an open sample model for demos; check its licence).
   One IFC per project, of the matching building type.
3. **Link elements to activities.** Each element needs the activity id (`P03-A05`) in the IFC task field the 4D backend
   reads (`Text1`, or the tag fallback), or manual links in the backend. Rule of thumb: footings/foundations ->
   Substructure, columns/beams/slabs/structural walls/stairs -> Superstructure, pipes/ducts/fixtures -> MEP,
   doors/windows/finishes/furniture -> Finishes. Design, Procurement, Mobilization, T&C and Handover have no geometry.
   9 phases give a coarse 4D. For element-level 4D, the source schedule needs per-level activities
   (e.g. "Superstructure - Level 2"), which has to come from the real scheduling tool (Primavera / MS Project).
4. **Feed the 4D engine from the pipeline.** Export `schedule.csv` (task_code = activity_id, planned dates, budget share)
   and `progress.csv` (one report per activity per snapshot) from `con_activities`, upload them with the IFC to the
   4D backend, and let it export the 7 CSVs with `construction = P03`. They land in `raw/construction/4d_*/`;
   the pipeline already handles multiple constructions.
5. **Registry instead of code.** Add a small feed `raw/construction/4d_models/4d_models.csv`
   (`construction, project_id, model_version, name, stall_days, late_start_enabled`) -> silver -> gold view
   `con_4d_models` (FK `project_id` -> `con_projects`). Change `lib/fourd.ts` to read that view, then delete `FOURD_PROJECTS`.
6. **Publish the model package** to `<FOURD_MODEL_BASE_URL>/P03/v1/` (`model.glb`, `elements.json`).

Data caveats to fix at the source, or the 4D view will show them faithfully:
- The 4D timeline is only as good as the progress history. With one snapshot, everything before 2026-10-31 shows 0%.
  Keep a snapshot per week (bronze keeps every upload) so history builds up.
- Identical `actual_pct_complete` on all activities of a project and empty `actual_end` on 100%-planned phases are
  generated-data artefacts. Real activity-level progress is needed for a meaningful 4D.

## Adding a project (once the registry exists)

1. Its 4D CSVs land in `raw/construction/4d_*/` with `construction` = project id; the pipeline needs no change.
2. Publish the model package to `<FOURD_MODEL_BASE_URL>/<project id>/v1/` (`model.glb`, `elements.json`).
3. Add one row to `4d_models.csv`. Until the registry exists: one line in `FOURD_PROJECTS` in `lib/fourd.ts`.

## Automating later

- **Data:** the 4D backend (or an export job) writes the 7 CSVs to `raw/construction/4d_*/` on a schedule or after each
  progress upload. An S3 event or EventBridge schedule starts a Glue workflow: bronze -> silver -> gold refresh.
  The dashboard picks up new data within its 10-minute cache. No app change needed.
- **Models:** when a new IFC version is processed, the backend writes `model.glb` and `elements.json` to
  `s3://<bucket>/models/<construction>/v<N+1>/` and bumps `modelVersion` (later: read it from a small gold table
  instead of `lib/fourd.ts`). New folder per version, so CDN caches never serve an old model.
- **Hosting models:** set `NEXT_PUBLIC_FOURD_MODEL_BASE_URL` to the CloudFront URL. For private models, replace the
  public URL with signed URLs issued by an API route.
- **Clean-up:** the `viewer_url` columns in the 4D exports still point at Netlify. The dashboard ignores them; they can
  be dropped from the export.
