"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { sar, pct } from "@/lib/format";
import { Card, Kpi, ProgressBar, StatusPill } from "@/components/ui";
import Tabs from "@/components/Tabs";
import { LevelStack, ProgressCurve } from "@/components/charts";
import type { Row } from "@/lib/types";

// The 3D viewer (three.js) is large, so it loads only when the 4D Model tab opens.
const Viewer4D = dynamic(() => import("@/bim4d/Viewer4D"), {
  ssr: false,
  loading: () => <div className="loading">Loading 4D viewer…</div>,
});

const TABS = ["Progress", "Tasks", "4D Model"] as const;
type Tab = (typeof TABS)[number];
const VIEW_PARAM: Record<Tab, string | null> = { Progress: null, Tasks: "tasks", "4D Model": "4d" };
const tabFromView = (view: string | null): Tab => TABS.find((t) => VIEW_PARAM[t] === view) ?? TABS[0];
const day = (d: unknown) => (d ? String(d).slice(0, 10) : "—");
const dash = (v: unknown) => (v == null ? "—" : String(v));

interface Props {
  /** construction code of the model (the `construction` column of the con_4d_* views) */
  construction: string;
  kpi: Row[];
  tasks: Row[];
  levels: Row[];
  /** ?view= of the page URL */
  initialView?: string | null;
}

/**
 * 4D section of a project page. Rows come from the con_4d_* gold views; rows with is_past = false are
 * projections. The "4D Model" tab is the 3D viewer, reading the same gold views through /api/4d.
 * The URL holds the state: ?view=4d&task=T-L1-STR&date=2026-11-18 opens the viewer on that task.
 */
export default function Construction4DView({ construction, kpi, tasks, levels, initialView = null }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState(() => tabFromView(initialView));

  // Switch tab and keep it in the URL (shareable). Extra params (task, element, date) go to the viewer.
  const go = (next: Tab, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams();
    const view = VIEW_PARAM[next];
    if (view) q.set("view", view);
    for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
    const qs = q.toString();
    router.replace(qs ? `?${qs}` : "?", { scroll: false });
    setTab(next);
  };

  const { curve, now } = useMemo(() => {
    const rows = [...kpi].sort((a, b) => String(a.kpi_date).localeCompare(String(b.kpi_date)));
    const past = rows.filter((r) => r.is_past);
    const lastPast = past[past.length - 1];
    const curve = rows.map((r) => ({
      date: String(r.kpi_date),
      planned: r.planned_percent,
      actual: r.is_past ? r.actual_percent : undefined,
      // The projection starts at the last real point so the dashed line joins the solid one.
      projected: !r.is_past || r === lastPast ? r.actual_percent : undefined,
    }));
    return { curve, now: lastPast };
  }, [kpi]);

  const levelRows = useMemo(() => {
    const past = levels.filter((r) => r.is_past);
    const latest = past.reduce((m, r) => (String(r.snapshot_date) > m ? String(r.snapshot_date) : m), "");
    return past
      .filter((r) => String(r.snapshot_date) === latest)
      .sort((a, b) => a.level_order - b.level_order)
      .map((r) => ({ ...r }));
  }, [levels]);

  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => (a.status_order ?? 99) - (b.status_order ?? 99) || String(a.task_code).localeCompare(String(b.task_code))),
    [tasks]
  );
  const attention = tasks.filter((t) => t.needs_attention);
  const building = tasks[0]?.construction_name || tasks[0]?.construction || "";

  if (!now) return <div className="error">No past KPI rows found in con_4d_progress_kpi for this model.</div>;

  return (
    <>
      <h2 style={{ fontSize: 16, margin: "8px 0 12px" }}>4D Model Dashboard{building ? `: ${building}` : ""}</h2>
      <Tabs tabs={TABS} active={tab} onChange={(t) => go(t)} />

      {tab === "Progress" && (
        <>
          <div className="grid g6">
            <Kpi label="Actual Progress" value={pct(now.actual_percent)} tone="blue" sub={`As of ${day(now.kpi_date)}`} />
            <Kpi label="Planned Progress" value={pct(now.planned_percent)} />
            <Kpi
              label="Schedule Variance"
              value={`${now.schedule_variance_pct > 0 ? "+" : ""}${Number(now.schedule_variance_pct).toFixed(1)} pts`}
              tone={now.schedule_variance_pct >= 0 ? "green" : "red"}
            />
            <Kpi label="SPI" value={Number(now.spi).toFixed(2)} tone={now.spi >= 1 ? "green" : "red"} sub="Earned / planned value" />
            <Kpi label="CPI" value={Number(now.cpi).toFixed(2)} tone={now.cpi >= 1 ? "green" : "red"} sub="Earned value / actual cost" />
            <Kpi label="Needs Attention" value={attention.length} tone={attention.length ? "red" : "green"} sub={`of ${tasks.length} tasks`} />
          </div>

          <div className="grid g-main">
            <Card title="Planned vs Actual Progress">
              <ProgressCurve data={curve} />
              <div style={{ color: "#8b95a8", fontSize: 12 }}>
                The dashed line assumes no further progress after {day(now.kpi_date)}.
              </div>
            </Card>
            <Card title="Task Status Today">
              {[
                ["Completed", now.tasks_completed, "#22c3a6"],
                ["In progress", now.tasks_in_progress, "#4f8cff"],
                ["Delayed", now.tasks_delayed, "#ef5350"],
                ["Stalled", now.tasks_stalled, "#e8893a"],
                ["Late start", now.tasks_late_start, "#f5a623"],
                ["Not started", now.tasks_not_started, "#4b5563"],
              ].map(([label, n, c]) => (
                <div key={label} className="row" style={{ marginBottom: 8 }}>
                  <span><span style={{ color: c }}>●</span> {label}</span>
                  <strong>{n ?? 0}</strong>
                </div>
              ))}
              <div className="row" style={{ marginTop: 14, marginBottom: 0 }}>
                <span style={{ color: "#8b95a8" }}>Earned value</span><strong>{sar(now.earned_value)}</strong>
              </div>
              <div className="row" style={{ marginBottom: 0 }}>
                <span style={{ color: "#8b95a8" }}>Actual cost</span><strong>{sar(now.actual_cost)}</strong>
              </div>
            </Card>
          </div>

          {levelRows.length > 0 && (
            <Card title="Elements by Level and Status">
              <LevelStack data={levelRows} />
            </Card>
          )}
        </>
      )}

      {tab === "Tasks" && (
        <Card title="Tasks">
          <table>
            <thead>
              <tr>
                <th>Task</th><th>Contractor</th><th>Status</th><th>Progress</th><th>Planned</th>
                <th>Planned finish</th><th>Finish variance</th><th>Overdue</th><th>Stalled</th><th>Last remark</th><th></th>
              </tr>
            </thead>
            <tbody>
              {sortedTasks.map((t) => (
                <tr key={t.task_code}>
                  <td>
                    <strong>{t.task_name}</strong>
                    <div style={{ color: "#8b95a8", fontSize: 12 }}>{t.task_code}</div>
                  </td>
                  <td>{t.contractor}</td>
                  <td><StatusPill status={t.status_label} /></td>
                  <td style={{ minWidth: 140 }}><ProgressBar value={t.percent_complete} /></td>
                  <td>{pct(t.planned_percent, 0)}</td>
                  <td>{day(t.planned_end)}</td>
                  <td className={t.days_finish_variance > 0 ? "red" : t.days_finish_variance < 0 ? "green" : ""}>
                    {t.days_finish_variance == null ? "—" : `${t.days_finish_variance > 0 ? "+" : ""}${t.days_finish_variance} d`}
                  </td>
                  <td className={t.days_overdue ? "red" : ""}>{dash(t.days_overdue)}</td>
                  <td className={t.days_stalled ? "amber" : ""}>{dash(t.days_stalled)}</td>
                  <td style={{ maxWidth: 220, color: "#8b95a8", fontSize: 12 }}>{t.last_remarks || "—"}</td>
                  <td>
                    <button type="button" className="tab" style={{ whiteSpace: "nowrap" }} onClick={() => go("4D Model", { task: t.task_code })}>
                      Open in 4D
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "4D Model" && <Viewer4D code={construction} />}
    </>
  );
}
