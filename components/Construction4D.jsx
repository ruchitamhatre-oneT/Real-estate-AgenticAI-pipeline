"use client";

import { useMemo, useState } from "react";
import { sar, pct } from "@/lib/format";
import { Card, Kpi, ProgressBar, StatusPill } from "@/components/ui";
import Tabs from "@/components/Tabs";
import { LevelStack, ProgressCurve } from "@/components/charts";

const TABS = ["Progress", "Tasks", "4D Model"];
const day = (d) => (d ? String(d).slice(0, 10) : "—");
const dash = (v) => (v == null ? "—" : v);

/** Rows come from gold views over the 4D exports. Rows with is_past = false are projections. */
export default function Construction4DView({ kpi, tasks, levels, viewerUrl }) {
  // Used inside a project page, which already has its own heading.
  const [tab, setTab] = useState(TABS[0]);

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
      <Tabs tabs={TABS} active={tab} onChange={setTab} />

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
                    {t.viewer_url && (
                      <a href={t.viewer_url} target="_blank" rel="noreferrer" className="blue" style={{ whiteSpace: "nowrap" }}>
                        Open in 4D
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "4D Model" && (
        <Card title="4D Model" right={<a href={viewerUrl} target="_blank" rel="noreferrer" className="blue">Open in new tab</a>}>
          <iframe
            src={viewerUrl}
            title="4D BIM viewer"
            style={{ width: "100%", height: "78vh", border: "1px solid #1f2a40", borderRadius: 8, background: "#000" }}
            allow="fullscreen"
          />
        </Card>
      )}
    </>
  );
}
