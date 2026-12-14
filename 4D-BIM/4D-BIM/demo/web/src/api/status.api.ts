/**
 * Demo data layer: same functions as the real app's API client, but reading the static snapshot in
 * public/demo-data (exported from the real backend by demo/scripts/export_demo_data.py).
 * No status rules are computed here – every status, sentence and KPI was produced by the backend;
 * this file only looks values up by date.
 */
import { DATA_URL } from "@/lib/config";
import { segmentAt } from "@/lib/status";
import type { Construction } from "@/types/constructions.types";
import type { Dashboard, ElementDetail, HistoryItem, Status, TaskBase, TaskDetail, TaskState, TaskWithState, Timeline } from "@/types/status.types";

interface DemoTask extends TaskBase {
  element_count: number;
  history: Omit<HistoryItem, "after_as_of">[];
  global_ids: string[];
}

interface DayFile {
  tasks: Record<string, TaskState>;
  dashboard: Pick<Dashboard, "kpis" | "task_status_counts" | "element_status_counts" | "by_level"> & {
    attention: string[];
    upcoming: string[];
  };
}

type DemoElements = Record<string, Pick<ElementDetail, "element" | "link">>;
type DemoDashboard = Pick<Dashboard, "s_curve" | "statuses">;

const cache = new Map<string, Promise<unknown>>();

function load<T>(file: string): Promise<T> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(`${DATA_URL}/${file}`).then((r) => {
      if (!r.ok) throw new Error(`Could not load demo data (${file}, HTTP ${r.status})`);
      return r.json();
    });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p as Promise<T>;
}

const timelineFile = () => load<Timeline>("timeline.json");
const tasksFile = () => load<DemoTask[]>("tasks.json");

/** Day files exist for every date of the timeline range; outside it the nearest end is used. */
async function clamp(d: string): Promise<string> {
  const t = await timelineFile();
  if (!d || d < t.range.start) return t.range.start;
  if (d > t.range.end) return t.range.end;
  return d;
}

async function day(d: string): Promise<{ date: string; data: DayFile }> {
  const date = await clamp(d);
  return { date, data: await load<DayFile>(`day/${date}.json`) };
}

function strip(t: DemoTask): TaskBase & { element_count: number } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { history, global_ids, ...rest } = t;
  return rest;
}

function history(t: DemoTask, asOf: string): HistoryItem[] {
  return t.history.map((h) => ({ ...h, after_as_of: h.report_date > asOf }));
}

async function tasksAt(asOf: string): Promise<TaskWithState[]> {
  const [all, { data }] = await Promise.all([tasksFile(), day(asOf)]);
  return all.map((t) => ({ ...strip(t), state: data.tasks[t.task_code] }));
}

export const statusApi = {
  timeline: (_code: string) => timelineFile(),

  tasks: (_code: string, asOf: string) => tasksAt(asOf),

  task: async (_code: string, taskCode: string, asOf: string): Promise<TaskDetail> => {
    const [all, { date, data }] = await Promise.all([tasksFile(), day(asOf)]);
    const t = all.find((x) => x.task_code === taskCode.toUpperCase());
    if (!t) throw new Error("Task not found");
    return { ...strip(t), as_of: date, state: data.tasks[t.task_code], history: history(t, date), global_ids: t.global_ids };
  },

  element: async (_code: string, gid: string, asOf: string): Promise<ElementDetail> => {
    const [elements, tl, all, { date, data }] = await Promise.all([load<DemoElements>("elements.json"), timelineFile(), tasksFile(), day(asOf)]);
    const el = elements[gid];
    if (!el) throw new Error("Element not found");
    const row = tl.elements.find((e) => e[0] === gid);
    const group = row ? row[1] : -1;
    const seg = group >= 0 ? segmentAt(tl.groups[group].segments, date) : { status: "no_link" as Status, pct: 0 };
    const tasks = el.link.task_codes
      .map((c) => all.find((t) => t.task_code === c))
      .filter((t): t is DemoTask => !!t)
      .map((t) => ({ ...strip(t), state: data.tasks[t.task_code], history: history(t, date) }));
    const meta = tl.statuses[seg.status];
    const text = seg.status === "no_link" ? "This element is not linked to any schedule task" : tasks.length > 1 ? `${tasks.length} tasks, ${seg.pct}% complete overall` : "";
    return {
      as_of: date,
      element: el.element,
      link: el.link,
      status: { status: seg.status, label: meta.label, color: meta.color, percent_complete: seg.pct, text },
      tasks,
    };
  },

  dashboard: async (_code: string, asOf: string): Promise<Dashboard> => {
    const [{ date, data }, fixed, list] = await Promise.all([day(asOf), load<DemoDashboard>("dashboard.json"), tasksAt(asOf)]);
    const byCode = new Map(list.map((t) => [t.task_code, t]));
    const pick = (codes: string[]) => codes.map((c) => byCode.get(c)).filter((t): t is TaskWithState => !!t);
    return {
      as_of: date,
      statuses: fixed.statuses,
      s_curve: fixed.s_curve,
      kpis: data.dashboard.kpis,
      task_status_counts: data.dashboard.task_status_counts,
      element_status_counts: data.dashboard.element_status_counts,
      by_level: data.dashboard.by_level,
      attention: pick(data.dashboard.attention),
      upcoming: pick(data.dashboard.upcoming),
    };
  },
};

export const demoApi = {
  construction: () => load<Construction & { snapshot_date: string; generated_at: string }>("construction.json"),
};
