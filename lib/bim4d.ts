import "server-only";
import { currentUser } from "./session";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Construction } from "@/bim4d/types/constructions.types";
import type {
  ElementDetail,
  HistoryItem,
  Segment,
  Status,
  StatusMeta,
  TaskBase,
  TaskDetail,
  TaskState,
  TaskWithState,
  Timeline,
} from "@/bim4d/types/status.types";
import { getView } from "./athena";
import { diffDays, fmtDate as fmt, isIsoDate, toIsoDate as iso } from "./dates";
import { round, toNumber as num } from "./format";
import { byConstruction, modelUrl, type FourDModel } from "./fourd";
import { errorMessage, log } from "./log";
import type { Row } from "./types";

// Server-side data layer for the 4D viewer. Everything comes from the lakehouse gold views,
// filtered by construction:
//   con_4d_task_status        tasks as of the latest snapshot (schedule fields)
//   con_4d_task_status_daily  status and % of every task on every day (drives the time slider)
//   con_4d_element_status     3D elements and their task links
//   con_4d_progress_history   progress reports (history, remarks, actual dates). Optional.
// Geometry and IFC properties come from the model package (model.glb, elements.json).
//
// Statuses are NOT recomputed here. They are read from con_4d_task_status_daily, which the 4D status
// engine produced. This file only reshapes rows and derives display fields (dates, day counts, sentences)
// with the same rules as the 4D backend's status/engine.py and status/texts.py.

export class DataError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

export const STATUS_META: Record<Status, StatusMeta> = {
  completed: { label: "Completed", color: "#22C55E" },
  in_progress: { label: "In progress", color: "#3B82F6" },
  delayed: { label: "Delayed", color: "#EF4444" },
  stalled: { label: "Stalled", color: "#F97316" },
  late_start: { label: "Late start", color: "#F9A8D4" },
  not_started: { label: "Not started", color: "#9CA3AF" },
  no_link: { label: "No schedule link", color: "#E5E7EB" },
};
// Higher = needs more attention. Used to combine several tasks on one element (engine.SEVERITY).
const SEVERITY: Partial<Record<Status, number>> = { completed: 0, not_started: 1, in_progress: 2, late_start: 3, delayed: 4, stalled: 5 };

// ---------------------------------------------------------------- sentence helpers (texts.py)
const round1 = (n: number) => round(n, 1);
const days = (n: number) => (Math.abs(n) === 1 ? `${n} day` : `${n} days`);
const pctText = (p: number) => `${Number(p)}%`;

// ---------------------------------------------------------------- types of the in-memory model
interface Rows {
  tasks: Row[];
  daily: Row[];
  elements: Row[];
  history: Row[];
}
interface Task {
  base: TaskBase & { planned_start: string; planned_end: string };
  snapshot: Row;
}
interface Day {
  date: string;
  status: Status;
  pct: number;
  planned: number;
  row: Row;
}
interface Report {
  date: string;
  pct: number;
  actual_start: string | null;
  actual_end: string | null;
  actual_cost: number | null;
  remarks: string;
  reported_by: string;
  file: string | null;
  version: number | null;
}
interface ElementLink {
  row: Row;
  /** task codes on the element */
  codes: string[];
  /** codes that exist in the schedule */
  known: string[];
  group: number;
}
type Cfg = FourDModel & { projectId: string };
interface Model {
  cfg: Cfg;
  today: string;
  range: { start: string; end: string };
  tasks: Task[];
  taskByCode: Map<string, Task>;
  dailyIndex: Map<string, Map<string, Day>>;
  dailyByTask: Map<string, Day[]>;
  historyByTask: Map<string, Report[]>;
  taskSegments: Map<string, Segment[]>;
  groups: { task_codes: string[]; segments: Segment[] }[];
  levels: string[];
  classes: string[];
  elements: Timeline["elements"];
  elementByGid: Map<string, ElementLink>;
  elementCount: Map<string, number>;
  duration: (t: Task) => number;
}
type ElementMeta = Record<string, Partial<ElementDetail["element"]> & { link_source?: "ifc" | "manual" }>;

// ---------------------------------------------------------------- loading
const NO_HISTORY: Row[] = [];

async function loadRows(code: string): Promise<Rows> {
  const f = { construction: code };
  const [tasks, daily, elements, history] = await Promise.all([
    getView("con_4d_task_status", f),
    getView("con_4d_task_status_daily", f),
    getView("con_4d_element_status", f),
    getView("con_4d_progress_history", f),
  ]);
  const err = [tasks, daily, elements].find((r) => r.error)?.error;
  if (err) throw new DataError(err);
  if (!tasks.data?.length || !daily.data?.length) throw new DataError(`No 4D data for ${code} in the gold views.`, 404);
  if (history.error) log.warn("bim4d.history_unavailable", { construction: code, error: history.error });
  return { tasks: tasks.data, daily: daily.data, elements: elements.data ?? [], history: history.data ?? NO_HISTORY };
}

const g = globalThis as typeof globalThis & {
  __bim4d?: { models: Map<string, { rows: Rows; model: Model }>; meta: Map<string, ElementMeta> };
};
g.__bim4d ??= { models: new Map(), meta: new Map() };
const memo = g.__bim4d;

/** Model built from the current rows. Rebuilt whenever the Athena cache hands back new row arrays. */
export async function getModel(code: string): Promise<Model> {
  const cfg = byConstruction(code);
  if (!cfg) throw new DataError(`Unknown construction: ${code}`, 404);
  const rows = await loadRows(code);
  const hit = memo.models.get(code);
  const keys: (keyof Rows)[] = ["tasks", "daily", "elements", "history"];
  if (hit && keys.every((k) => hit.rows[k] === rows[k])) return hit.model;
  const model = build(cfg, rows);
  memo.models.set(code, { rows, model });
  return model;
}

/** IFC metadata per element from the model package (elements.json). Empty object if unavailable. */
async function elementMeta(cfg: Cfg): Promise<ElementMeta> {
  const url = modelUrl(cfg, "elements.json");
  const hit = memo.meta.get(url);
  if (hit) return hit;
  let meta: ElementMeta = {};
  try {
    if (url.startsWith("/")) {
      const root = path.join(process.cwd(), "public");
      const file = path.join(root, decodeURIComponent(url));
      if (!file.startsWith(root + path.sep)) throw new Error("bad path");
      meta = JSON.parse(await readFile(file, "utf8"));
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      meta = await res.json();
    }
  } catch (e) {
    log.warn("bim4d.element_meta_unavailable", { construction: cfg.construction, url, error: errorMessage(e) });
    return {}; // Retry on the next lookup instead of caching a transient failure.
  }
  memo.meta.set(url, meta);
  return meta;
}

// ---------------------------------------------------------------- build
function build(cfg: Cfg, rows: Rows): Model {
  const taskRows = [...rows.tasks].sort(
    (a, b) => String(a.planned_start).localeCompare(String(b.planned_start)) || String(a.task_code).localeCompare(String(b.task_code)),
  );
  const tasks: Task[] = taskRows.map((t) => ({
    base: {
      id: t.task_code,
      task_code: t.task_code,
      task_name: t.task_name ?? "",
      wbs: t.wbs ?? "",
      contractor: t.contractor ?? "",
      planned_start: iso(t.planned_start) ?? "",
      planned_end: iso(t.planned_end) ?? "",
      baseline_start: iso(t.baseline_start) ?? iso(t.planned_start) ?? "",
      baseline_end: iso(t.baseline_end) ?? iso(t.planned_end) ?? "",
      planned_cost: num(t.planned_cost),
      in_current_schedule: t.in_current_schedule !== false,
    },
    snapshot: t,
  }));
  const taskByCode = new Map(tasks.map((t) => [t.base.task_code, t]));
  const duration = (t: Task) => Math.max(1, diffDays(t.base.planned_end, t.base.planned_start) + 1);

  // daily rows per task, date-sorted
  const dailyByTask = new Map<string, Day[]>();
  const dateSet = new Set<string>();
  let today: string | null = null;
  for (const r of rows.daily) {
    const d = iso(r.status_date);
    if (!d) continue;
    dateSet.add(d);
    if (r.is_past && (!today || d > today)) today = d;
    const list = dailyByTask.get(r.task_code) ?? [];
    list.push({ date: d, status: r.status, pct: num(r.percent_complete) ?? 0, planned: num(r.planned_percent) ?? 0, row: r });
    dailyByTask.set(r.task_code, list);
  }
  const dates = [...dateSet].sort();
  for (const list of dailyByTask.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  const dailyIndex = new Map([...dailyByTask].map(([code, list]) => [code, new Map(list.map((x) => [x.date, x]))]));
  today ??= iso(taskRows[0]?.as_of) ?? dates[dates.length - 1];

  // progress reports per task, date-sorted
  const historyByTask = new Map<string, Report[]>();
  for (const r of rows.history) {
    const date = iso(r.report_date);
    if (!date) continue;
    const list = historyByTask.get(r.task_code) ?? [];
    list.push({
      date,
      pct: num(r.percent_complete) ?? 0,
      actual_start: iso(r.actual_start),
      actual_end: iso(r.actual_end),
      actual_cost: num(r.actual_cost),
      remarks: r.remarks ?? "",
      reported_by: r.reported_by ?? "",
      file: r.report_source_file ?? null,
      version: num(r.source_version),
    });
    historyByTask.set(r.task_code, list);
  }
  for (const list of historyByTask.values()) list.sort((a, b) => a.date.localeCompare(b.date));

  // segments: merge consecutive days with the same status and %
  const merge = (points: Segment[]): Segment[] => {
    const out: Segment[] = [];
    for (const p of points) {
      const last = out[out.length - 1];
      if (last && last.status === p.status && last.pct === p.pct) continue;
      out.push({ from: p.from, status: p.status, pct: p.pct });
    }
    return out;
  };
  const taskSegments = new Map<string, Segment[]>();
  for (const t of tasks) {
    const list = dailyByTask.get(t.base.task_code) ?? [];
    taskSegments.set(t.base.task_code, merge(list.map((x) => ({ from: x.date, status: x.status, pct: round1(x.pct) }))));
  }

  // elements, levels, classes, groups (elements sharing the same task codes)
  const byLevel = (a: Row, b: Row) => (a.level_order ?? 99) - (b.level_order ?? 99);
  const elRows = [...rows.elements].sort((a, b) => byLevel(a, b) || String(a.global_id).localeCompare(String(b.global_id)));
  const levels: string[] = [];
  const levelIndex = new Map<string, number>();
  for (const e of elRows) {
    const lv: string = e.level || "";
    if (lv && !levelIndex.has(lv)) {
      levelIndex.set(lv, levels.length);
      levels.push(lv);
    }
  }
  const classes: string[] = [];
  const classIndex = new Map<string, number>();
  const groups: Model["groups"] = [];
  const groupIndex = new Map<string, number>();
  const elements: Model["elements"] = [];
  const elementByGid = new Map<string, ElementLink>();
  const elementCount = new Map<string, number>();
  for (const e of elRows) {
    const codes = String(e.task_codes ?? "")
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const known = codes.filter((c) => taskByCode.has(c));
    known.forEach((c) => elementCount.set(c, (elementCount.get(c) ?? 0) + 1));
    let gi = -1;
    if (known.length) {
      const key = known.join("|");
      if (!groupIndex.has(key)) {
        groupIndex.set(key, groups.length);
        groups.push({ task_codes: known, segments: [] });
      }
      gi = groupIndex.get(key)!;
    }
    if (!classIndex.has(e.ifc_class)) {
      classIndex.set(e.ifc_class, classes.length);
      classes.push(e.ifc_class);
    }
    elements.push([e.global_id, gi, levelIndex.get(e.level || "") ?? -1, classIndex.get(e.ifc_class)!, e.name ?? ""]);
    elementByGid.set(e.global_id, { row: e, codes, known, group: gi });
  }

  const model: Model = {
    cfg,
    today,
    range: { start: dates[0], end: dates[dates.length - 1] },
    tasks,
    taskByCode,
    dailyIndex,
    dailyByTask,
    historyByTask,
    taskSegments,
    groups,
    levels,
    classes,
    elements,
    elementByGid,
    elementCount,
    duration,
  };

  // group segments: combine the tasks of each group on every day
  for (const grp of groups) {
    grp.segments = merge(
      dates.map((d) => {
        const [status, pct] = combine(model, grp.task_codes, d);
        return { from: d, status, pct };
      }),
    );
  }
  return model;
}

/** engine.combine: % weighted by planned duration, status = most severe unfinished status. */
function combine(model: Model, codes: string[], d: string): [Status, number] {
  const states = codes.flatMap((c) => {
    const x = model.dailyIndex.get(c)?.get(d);
    return x ? [{ dur: model.duration(model.taskByCode.get(c)!), status: x.status, pct: x.pct }] : [];
  });
  if (!states.length) return ["no_link", 0];
  const total = states.reduce((s, x) => s + x.dur, 0);
  const pct = round1(states.reduce((s, x) => s + x.dur * x.pct, 0) / total);
  const open = states.filter((x) => x.status !== "completed");
  if (!open.length) return ["completed", 100];
  let worst = open.reduce((w, x) => ((SEVERITY[x.status] ?? 0) > (SEVERITY[w.status] ?? 0) ? x : w)).status;
  if (worst === "not_started" && (open.length < states.length || pct > 0)) worst = "in_progress";
  return [worst, pct];
}

// ---------------------------------------------------------------- per-date views
export function clampDate(model: Model, d: string | null): string {
  if (!isIsoDate(d)) return model.today;
  if (d < model.range.start) return model.range.start;
  if (d > model.range.end) return model.range.end;
  return d;
}

/** TaskState on date d (shape of the backend's state_dict). */
function stateAt(model: Model, code: string, d: string): TaskState {
  const t = model.taskByCode.get(code)!;
  const x = model.dailyIndex.get(code)?.get(d);
  const status: Status = x?.status ?? "not_started";
  const pct = x?.pct ?? 0;
  const planned = x?.planned ?? 0;
  const series = (model.dailyByTask.get(code) ?? []).filter((y) => y.date <= d);
  const reports = (model.historyByTask.get(code) ?? []).filter((r) => r.date <= d);
  const last = reports[reports.length - 1] ?? null;
  const hasHistory = model.historyByTask.has(code);

  // last date the % increased
  let lastChange: string | null = null;
  let prev = 0;
  for (const p of hasHistory ? reports.map((r) => ({ date: r.date, pct: r.pct })) : series) {
    if (p.pct > prev) lastChange = p.date;
    prev = p.pct;
  }

  let actualStart: string | null = reports.find((r) => r.actual_start)?.actual_start ?? reports.find((r) => r.pct > 0)?.date ?? null;
  let actualEnd: string | null = null;
  if (pct >= 100) actualEnd = last?.actual_end ?? reports.find((r) => r.pct >= 100)?.date ?? last?.date ?? null;
  let lastReportDate: string | null = last?.date ?? null;
  let lastRemarks: string = last?.remarks ?? "";
  if (!hasHistory) {
    // No history view: use the daily series, and the snapshot row for the snapshot date.
    actualStart = series.find((y) => y.pct > 0)?.date ?? null;
    if (pct >= 100) actualEnd = series.find((y) => y.pct >= 100)?.date ?? null;
    lastReportDate = lastChange;
    if (d === model.today) {
      actualStart = iso(t.snapshot.actual_start) ?? actualStart;
      actualEnd = iso(t.snapshot.actual_end) ?? actualEnd;
      lastReportDate = iso(t.snapshot.last_report_date) ?? lastReportDate;
      lastRemarks = t.snapshot.last_remarks ?? "";
    }
  }

  const s: TaskState = {
    status,
    label: STATUS_META[status]?.label ?? status,
    color: STATUS_META[status]?.color ?? "#cccccc",
    text: "",
    percent_complete: pct,
    planned_percent: planned,
    actual_start: actualStart,
    actual_end: actualEnd,
    actual_cost: num(x?.row.actual_cost),
    last_report_date: lastReportDate,
    last_remarks: lastRemarks,
    last_change_date: lastChange,
    days_finish_variance: status === "completed" && actualEnd ? diffDays(actualEnd, t.base.planned_end) : null,
    days_overdue: num(x?.row.days_overdue),
    days_stalled: num(x?.row.days_stalled),
    days_to_start: status === "not_started" ? diffDays(t.base.planned_start, d) : null,
    days_left: status === "in_progress" ? diffDays(t.base.planned_end, d) : null,
    days_late_start: status === "late_start" ? diffDays(d, t.base.planned_start) : null,
  };
  s.text = taskSentence(t.base, s);
  return s;
}

/** texts.task_sentence */
function taskSentence(t: Task["base"], s: TaskState): string {
  const p = s.percent_complete;
  switch (s.status) {
    case "completed": {
      const v = s.days_finish_variance;
      const when = `Completed on ${fmt(s.actual_end)}`;
      if (v == null) return when;
      if (v > 0) return `${when}, ${days(v)} late (planned ${fmt(t.planned_end)})`;
      if (v < 0) return `${when}, ${days(-v)} early (planned ${fmt(t.planned_end)})`;
      return `${when}, on time`;
    }
    case "stalled": {
      let text = `No progress for ${days(s.days_stalled ?? 0)} (last increase ${fmt(s.last_change_date)}), ${pctText(p)} complete`;
      if (s.days_overdue) text += `, overdue by ${days(s.days_overdue)}`;
      return text;
    }
    case "delayed":
      return `Delayed by ${days(s.days_overdue ?? 0)}, ${pctText(p)} complete, planned finish ${fmt(t.planned_end)}`;
    case "late_start":
      return `Not started yet, planned start was ${fmt(t.planned_start)} (${days(s.days_late_start ?? 0)} ago)`;
    case "in_progress": {
      let text = `${pctText(p)} complete, finish planned ${fmt(t.planned_end)} (${days(s.days_left ?? 0)} left)`;
      if (s.planned_percent - p >= 10) text += `, behind plan (${pctText(s.planned_percent)} planned)`;
      else if (p - s.planned_percent >= 10) text += `, ahead of plan (${pctText(s.planned_percent)} planned)`;
      return text;
    }
    case "not_started":
      return `Starts ${fmt(t.planned_start)} (in ${days(s.days_to_start ?? 0)})`;
    default:
      return "";
  }
}

function historyList(model: Model, code: string, asOf: string): HistoryItem[] {
  return [...(model.historyByTask.get(code) ?? [])].reverse().map((r) => ({
    source: r.file ? { file: r.file, kind: "progress", version: r.version ?? 1, imported_at: null } : null,
    report_date: r.date,
    percent_complete: r.pct,
    actual_start: r.actual_start,
    actual_end: r.actual_end,
    actual_cost: r.actual_cost,
    remarks: r.remarks,
    reported_by: r.reported_by,
    after_as_of: r.date > asOf,
  }));
}

function segmentAt(segments: Segment[], d: string): Pick<Segment, "status" | "pct"> {
  let found: Segment | null = null;
  for (const s of segments) {
    if (s.from <= d) found = s;
    else break;
  }
  return found ?? { status: "not_started", pct: 0 };
}

// ---------------------------------------------------------------- API payloads (shapes in bim4d/types)
export type ConstructionPayload = Construction & { glb_url: string; snapshot_date: string };

export function constructionPayload(model: Model): ConstructionPayload {
  const { cfg } = model;
  const id = `${cfg.construction}-v${cfg.modelVersion}`;
  return {
    id: cfg.construction,
    code: cfg.construction,
    name: model.tasks[0]?.snapshot?.construction_name || cfg.name || cfg.construction,
    location: cfg.location ?? "",
    description: "",
    status: "ready",
    stall_days: cfg.stallDays ?? 7,
    late_start_enabled: cfg.lateStartEnabled ?? true,
    task_code_fallback: "none",
    msp_task_code_field: "",
    active_model_version_id: id,
    active_model: { id, version_no: cfg.modelVersion, status: "ready", element_count: model.elements.length },
    glb_url: modelUrl(cfg, "model.glb"),
    snapshot_date: model.today,
  };
}

export function timelinePayload(model: Model): Timeline {
  return {
    today: model.today,
    range: model.range,
    statuses: STATUS_META,
    rules: { stall_days: model.cfg.stallDays ?? 7, late_start_enabled: model.cfg.lateStartEnabled ?? true },
    tasks: model.tasks.map((t) => ({
      ...t.base,
      element_count: model.elementCount.get(t.base.task_code) ?? 0,
      segments: model.taskSegments.get(t.base.task_code) ?? [],
    })),
    groups: model.groups.map((g) => ({ task_codes: g.task_codes, segments: g.segments })),
    levels: model.levels,
    classes: model.classes,
    elements: model.elements,
  };
}

export function tasksPayload(model: Model, asOf: string | null): TaskWithState[] {
  const d = clampDate(model, asOf);
  return model.tasks.map((t) => ({
    ...t.base,
    element_count: model.elementCount.get(t.base.task_code) ?? 0,
    state: stateAt(model, t.base.task_code, d),
  }));
}

export function taskPayload(model: Model, taskCode: string, asOf: string | null): TaskDetail {
  const code = String(taskCode).toUpperCase();
  const t = model.taskByCode.get(code);
  if (!t) throw new DataError("Task not found", 404);
  const d = clampDate(model, asOf);
  const gids: string[] = [];
  for (const [gid, e] of model.elementByGid) if (e.known.includes(code)) gids.push(gid);
  return { as_of: d, ...t.base, state: stateAt(model, code, d), history: historyList(model, code, d), global_ids: gids };
}

export async function elementPayload(model: Model, gid: string, asOf: string | null): Promise<ElementDetail> {
  const e = model.elementByGid.get(gid);
  if (!e) throw new DataError("Element not found", 404);
  const d = clampDate(model, asOf);
  const meta = (await elementMeta(model.cfg))[gid];
  const seg = e.group >= 0 ? segmentAt(model.groups[e.group].segments, d) : { status: "no_link" as Status, pct: 0 };
  const status = seg.status;
  const text =
    status === "no_link"
      ? "This element is not linked to any schedule task"
      : e.known.length > 1
        ? `${e.known.length} tasks, ${Number(seg.pct)}% complete overall`
        : "";
  return {
    as_of: d,
    element: {
      global_id: gid,
      ifc_class: meta?.ifc_class ?? e.row.ifc_class,
      name: meta?.name ?? e.row.name ?? "",
      type_name: meta?.type_name ?? e.row.element_type ?? "",
      level: meta?.level ?? e.row.level ?? "",
      tag: meta?.tag ?? "",
      parent_global_id: meta?.parent_global_id ?? null,
      ifc_task_codes: meta?.ifc_task_codes ?? e.codes,
      properties: meta?.properties ?? {},
    },
    link: { source: meta?.link_source ?? "ifc", task_codes: e.codes, unknown_codes: e.codes.filter((c) => !model.taskByCode.has(c)) },
    status: { status, label: STATUS_META[status].label, color: STATUS_META[status].color, percent_complete: seg.pct, text },
    tasks: e.known.map((c) => ({ ...model.taskByCode.get(c)!.base, state: stateAt(model, c, d), history: historyList(model, c, d) })),
  };
}

// ---------------------------------------------------------------- route helpers
/** Route parameters are checked before any lookup: short, URL-safe identifiers only. */
const SAFE_ID = /^[A-Za-z0-9_$.-]{1,128}$/;

export function assertId(value: string, what: string): string {
  if (!SAFE_ID.test(value)) throw new DataError(`Invalid ${what}`, 400);
  return value;
}

/** ?as_of=YYYY-MM-DD, or null when absent. Any other value is rejected. */
export function asOfParam(request: Request): string | null {
  const v = new URL(request.url).searchParams.get("as_of");
  if (v == null || v === "") return null;
  if (!isIsoDate(v)) throw new DataError("as_of must be YYYY-MM-DD", 400);
  return v;
}

const ERROR_CODES: Record<number, string> = { 400: "VALIDATION_ERROR", 404: "NOT_FOUND", 503: "STORAGE_UNAVAILABLE" };

/**
 * Shared route-handler wrapper: JSON body, or { code, message } in the viewer's ApiError format.
 * Expected errors (DataError) keep their message; unexpected ones are logged and answered with a generic message.
 * Responses may be cached privately for a minute: the data changes at most once per pipeline run.
 */
export async function respond(fn: () => Promise<unknown>): Promise<Response> {
  if (!(await currentUser())) return Response.json({ message: "Sign in required" }, { status: 401 });
  try {
    return Response.json(await fn(), { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (e) {
    const known = e instanceof DataError;
    const status = known ? e.status : 500;
    if (status >= 500) log.error("bim4d.request_failed", { status, error: errorMessage(e) });
    return Response.json(
      { code: ERROR_CODES[status] ?? "INTERNAL_ERROR", message: known ? e.message : "Something went wrong. Please try again." },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
