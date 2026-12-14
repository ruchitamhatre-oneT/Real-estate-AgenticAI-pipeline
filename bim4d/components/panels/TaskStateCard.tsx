import type { HistoryItem, TaskBase, TaskState } from "@/bim4d/types/status.types";
import { fmtDate } from "@/lib/dates";
import { fmtNumber } from "@/lib/format";
import { ProgressBar, StatusBadge } from "@/bim4d/components/ui";
import { ProgressHistory } from "./ProgressHistory";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right text-slate-800">{children}</dd>
    </>
  );
}

function variance(state: TaskState): { text: string; color: string } | null {
  if (state.status === "completed" && state.days_finish_variance !== null) {
    const v = state.days_finish_variance;
    if (v > 0) return { text: `${v} days late`, color: "#DC2626" };
    if (v < 0) return { text: `${-v} days early`, color: "#16A34A" };
    return { text: "On time", color: "#16A34A" };
  }
  if (state.days_overdue) return { text: `${state.days_overdue} days overdue`, color: "#DC2626" };
  if (state.days_stalled) return { text: `No progress for ${state.days_stalled} days`, color: "#EA580C" };
  if (state.days_late_start) return { text: `Start ${state.days_late_start} days late`, color: "#DB2777" };
  return null;
}

export function TaskStateCard({ task, state, history, compact }: { task: TaskBase; state: TaskState; history?: HistoryItem[]; compact?: boolean }) {
  const v = variance(state);
  const baselineMoved = task.baseline_start !== task.planned_start || task.baseline_end !== task.planned_end;
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-[11px] text-slate-500">{task.task_code}</div>
          <div className="text-sm font-semibold text-slate-900">{task.task_name}</div>
          {task.contractor && <div className="text-xs text-slate-500">{task.contractor}</div>}
        </div>
        <StatusBadge label={state.label} color={state.color} />
      </div>

      <p className="text-sm text-slate-700">{state.text}</p>

      <div>
        <div className="mb-1 flex justify-between text-xs">
          <span className="font-semibold text-slate-800">{state.percent_complete}% complete</span>
          <span className="text-slate-500">planned {state.planned_percent}%</span>
        </div>
        <ProgressBar value={state.percent_complete} planned={state.planned_percent} color={state.color} />
      </div>

      {v && (
        <div className="rounded-md px-2 py-1 text-xs font-medium" style={{ backgroundColor: `${v.color}14`, color: v.color }}>
          {v.text}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
        <Row label="Planned start">{fmtDate(task.planned_start)}</Row>
        <Row label="Planned finish">{fmtDate(task.planned_end)}</Row>
        {baselineMoved && (
          <Row label="Original plan">
            {fmtDate(task.baseline_start)} → {fmtDate(task.baseline_end)}
          </Row>
        )}
        <Row label="Actual start">{fmtDate(state.actual_start)}</Row>
        <Row label="Actual finish">{fmtDate(state.actual_end)}</Row>
        <Row label="Last report">{fmtDate(state.last_report_date)}</Row>
        {task.planned_cost !== null && <Row label="Planned cost">{fmtNumber(task.planned_cost, 0)}</Row>}
        {state.actual_cost !== null && <Row label="Actual cost">{fmtNumber(state.actual_cost, 0)}</Row>}
        {task.wbs && <Row label="WBS">{task.wbs}</Row>}
      </dl>
      {state.last_remarks && <p className="rounded bg-slate-50 px-2 py-1 text-xs italic text-slate-600">“{state.last_remarks}”</p>}
      {!task.in_current_schedule && <p className="text-xs text-amber-700">This task is not in the latest schedule file.</p>}

      {!compact && history && (
        <div>
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Progress history</h4>
          <ProgressHistory items={history} />
        </div>
      )}
    </div>
  );
}
