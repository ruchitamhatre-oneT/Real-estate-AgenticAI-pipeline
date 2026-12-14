"use client";

import { useMemo } from "react";
import { useDateParam } from "@/hooks/useDateParam";
import { useRouter } from "next/navigation";
import { Suspense } from "react";
import { DEMO_CODE } from "@/lib/config";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { statusApi } from "@/api/status.api";
import { errorMessage } from "@/api/errorCodes";
import { Card, Dot, Spinner } from "@/components/ui";
import { addDays, diffDays, fmtDate, fmtMonth } from "@/lib/dates";
import { DEFAULT_STATUS_META, STATUS_ORDER } from "@/lib/status";
import { useTimeline } from "@/features/viewer/hooks/useViewerData";
import type { TaskWithState } from "@/types/status.types";

const ROW = 44;

export default function SchedulePage() {
  return (
    <Suspense>
      <TasksPage />
    </Suspense>
  );
}

function TasksPage() {
  const code = DEMO_CODE;
  const router = useRouter();
  const timeline = useTimeline(code);
  const [date, setAsOf] = useDateParam(timeline.data?.today);
  const tasks = useQuery({
    queryKey: ["tasks", code, date],
    queryFn: () => statusApi.tasks(code, date),
    enabled: !!date,
    placeholderData: keepPreviousData,
  });

  const range = timeline.data?.range;
  const months = useMemo(() => {
    if (!range) return [];
    const out: { label: string; left: number; width: number }[] = [];
    const total = diffDays(range.end, range.start);
    let d = `${range.start.slice(0, 7)}-01`;
    while (diffDays(d, range.end) <= 0) {
      const next = `${addDays(d, 32).slice(0, 7)}-01`;
      const a = Math.max(0, diffDays(d, range.start));
      const b = Math.min(total, diffDays(next, range.start));
      out.push({ label: fmtMonth(d), left: (a / total) * 100, width: ((b - a) / total) * 100 });
      d = next;
    }
    return out;
  }, [range]);

  if (timeline.isLoading || !range) return <Spinner className="flex-1" label="Loading schedule…" />;
  if (tasks.error) return <p className="p-6 text-sm text-red-600">{errorMessage(tasks.error)}</p>;
  const total = diffDays(range.end, range.start);
  const pos = (d: string) => (Math.min(total, Math.max(0, diffDays(d, range.start))) / total) * 100;
  const list: TaskWithState[] = (tasks.data ?? []).filter((t) => t.in_current_schedule);

  return (
    <main className="w-full space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-lg font-semibold">Schedule</h1>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Status on
          <input type="date" value={date} min={range.start} max={range.end} onChange={(e) => setAsOf(e.target.value)} className="h-8 rounded border border-slate-200 px-2" />
        </label>
        <button onClick={() => setAsOf(timeline.data!.today)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
          Today
        </button>
        <div className="ml-auto flex flex-wrap gap-3 text-xs text-slate-600">
          {STATUS_ORDER.filter((s) => s !== "no_link").map((s) => (
            <span key={s} className="flex items-center gap-1">
              <Dot color={DEFAULT_STATUS_META[s].color} /> {DEFAULT_STATUS_META[s].label}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-sm border border-slate-400 bg-white" /> planned
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 bg-slate-500" /> original plan
          </span>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex">
          <div className="w-[420px] shrink-0 border-r border-slate-200">
            <div className="flex h-9 items-center border-b border-slate-200 bg-slate-50 px-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span className="w-24">Code</span>
              <span className="flex-1">Task</span>
              <span className="w-24 text-right">Status</span>
            </div>
            {list.map((t) => (
              <button
                key={t.task_code}
                onClick={() => router.push(`/?task=${encodeURIComponent(t.task_code)}&date=${date}`)}
                className="flex w-full items-center border-b border-slate-100 px-3 text-left text-sm hover:bg-slate-50"
                style={{ height: ROW }}
                title="Show in 4D viewer"
              >
                <span className="w-24 font-mono text-[11px] text-slate-500">{t.task_code}</span>
                <span className="flex-1 truncate">
                  <span className="block truncate font-medium">{t.task_name}</span>
                  <span className="block truncate text-[11px] text-slate-400">
                    {t.contractor || "-"} · {t.element_count} el.
                  </span>
                </span>
                <span className="w-24 text-right text-xs font-medium" style={{ color: t.state.color }}>
                  {t.state.label}
                  <span className="block text-[11px] text-slate-500">{t.state.percent_complete}%</span>
                </span>
              </button>
            ))}
          </div>
          <div className="relative min-w-[700px] flex-1 overflow-x-auto">
            <div className="relative h-9 border-b border-slate-200 bg-slate-50">
              {months.map((m) => (
                <div key={m.label} className="absolute top-0 h-full overflow-hidden whitespace-nowrap border-l border-slate-200 px-1 text-[11px] leading-9 text-slate-500" style={{ left: `${m.left}%`, width: `${m.width}%` }}>
                  {m.label}
                </div>
              ))}
            </div>
            <div className="relative">
              {months.map((m) => (
                <div key={m.label} className="absolute top-0 h-full border-l border-slate-100" style={{ left: `${m.left}%` }} />
              ))}
              <div className="absolute top-0 z-10 h-full w-0.5 bg-red-500/80" style={{ left: `${pos(timeline.data!.today)}%` }} title={`Today ${fmtDate(timeline.data!.today)}`} />
              {date !== timeline.data!.today && <div className="absolute top-0 z-10 h-full w-0.5 bg-violet-500/80" style={{ left: `${pos(date)}%` }} title={`Selected ${fmtDate(date)}`} />}
              {list.map((t) => {
                const left = pos(t.planned_start);
                const width = Math.max(0.4, pos(addDays(t.planned_end, 1)) - left);
                const bl = pos(t.baseline_start);
                const bw = Math.max(0.4, pos(addDays(t.baseline_end, 1)) - bl);
                const moved = t.baseline_start !== t.planned_start || t.baseline_end !== t.planned_end;
                const actualEnd = t.state.actual_end || (t.state.actual_start ? date : null);
                return (
                  <div key={t.task_code} className="relative border-b border-slate-100" style={{ height: ROW }}>
                    <div
                      className="absolute top-2.5 h-4 overflow-hidden rounded-sm border border-slate-400 bg-white"
                      style={{ left: `${left}%`, width: `${width}%` }}
                      title={`${t.task_name}: planned ${fmtDate(t.planned_start)} → ${fmtDate(t.planned_end)} · ${t.state.text}`}
                    >
                      <div className="h-full" style={{ width: `${t.state.percent_complete}%`, backgroundColor: t.state.color }} />
                    </div>
                    {moved && <div className="absolute top-8 h-0.5 bg-slate-500" style={{ left: `${bl}%`, width: `${bw}%` }} title={`Original plan ${fmtDate(t.baseline_start)} → ${fmtDate(t.baseline_end)}`} />}
                    {t.state.actual_start && actualEnd && (
                      <div
                        className="absolute top-[30px] h-1 rounded-full opacity-80"
                        style={{ left: `${pos(t.state.actual_start)}%`, width: `${Math.max(0.3, pos(addDays(actualEnd, 1)) - pos(t.state.actual_start))}%`, backgroundColor: t.state.color }}
                        title={`Actual ${fmtDate(t.state.actual_start)} → ${t.state.actual_end ? fmtDate(t.state.actual_end) : "ongoing"}`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>
      <p className="text-xs text-slate-500">Bar = planned dates, fill = % complete (colored by status). Thin line under the bar = actual dates. Click a task to open it in the 4D viewer.</p>
    </main>
  );
}
