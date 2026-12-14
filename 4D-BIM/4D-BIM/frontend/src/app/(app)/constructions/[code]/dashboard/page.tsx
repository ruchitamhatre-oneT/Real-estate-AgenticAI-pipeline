"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useDateParam } from "@/hooks/useDateParam";
import { setQuery } from "@/lib/url";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { statusApi } from "@/api/status.api";
import { analyticsApi } from "@/api/analytics.api";
import { errorMessage } from "@/api/errorCodes";
import { Card, Spinner, Stat, StatusBadge } from "@/components/ui";
import { QuickSightFrame } from "@/components/dashboard/QuickSightFrame";
import { fmtDate, fmtMoney, fmtShort } from "@/lib/dates";
import { STATUS_ORDER } from "@/lib/status";
import { useTimeline } from "@/features/viewer/hooks/useViewerData";
import { cn } from "@/lib/cn";

export default function DashboardPage() {
  const { code } = useParams<{ code: string }>();
  const timeline = useTimeline(code);
  const [date, setAsOf] = useDateParam(timeline.data?.today);
  const search = useSearchParams();
  const tab = search.get("view") === "quicksight" ? "quicksight" : "builtin";
  const setTab = (v: "builtin" | "quicksight") => setQuery({ view: v === "quicksight" ? v : null }, "push");
  const cfg = useQuery({ queryKey: ["analytics-config"], queryFn: analyticsApi.config, staleTime: Infinity });
  const { data: d, isLoading, error } = useQuery({
    queryKey: ["dashboard", code, date],
    queryFn: () => statusApi.dashboard(code, date),
    enabled: !!date,
    placeholderData: keepPreviousData,
  });

  if (isLoading || !d) return <Spinner className="flex-1" label="Loading dashboard…" />;
  if (error) return <p className="p-6 text-sm text-red-600">{errorMessage(error)}</p>;
  const k = d.kpis;
  const pie = STATUS_ORDER.filter((s) => s !== "no_link" && d.task_status_counts[s]).map((s) => ({ name: d.statuses[s].label, value: d.task_status_counts[s], color: d.statuses[s].color }));

  return (
    <main className="w-full space-y-5 p-6">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-lg font-semibold">Dashboard</h1>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          As of
          <input type="date" value={date} onChange={(e) => setAsOf(e.target.value)} className="h-8 rounded border border-slate-200 px-2" />
        </label>
        <button onClick={() => setAsOf(timeline.data!.today)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
          Today
        </button>
        {cfg.data?.quicksight_enabled && (
          <div className="ml-auto flex rounded-md border border-slate-200 bg-white p-0.5 text-sm">
            {(["builtin", "quicksight"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={cn("rounded px-3 py-1", tab === t ? "bg-slate-900 text-white" : "text-slate-600")}>
                {t === "builtin" ? "Overview" : "QuickSight"}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === "quicksight" ? (
        <Card>
          <QuickSightFrame code={code} asOf={date} />
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Stat label="Complete" value={`${k.percent_complete}%`} sub={`planned ${k.planned_percent}%`} accent={k.schedule_variance_pct < -5 ? "#EA580C" : "#16A34A"} />
            <Stat label="Schedule variance" value={`${k.schedule_variance_pct > 0 ? "+" : ""}${k.schedule_variance_pct}%`} sub={k.spi !== null ? `SPI ${k.spi}` : undefined} accent={k.schedule_variance_pct < 0 ? "#DC2626" : "#16A34A"} />
            <Stat label="Tasks completed" value={`${k.tasks_completed} / ${k.tasks_total}`} />
            <Stat label="Delayed" value={k.tasks_delayed} accent={k.tasks_delayed ? "#DC2626" : undefined} sub={k.tasks_late_start ? `+${k.tasks_late_start} late start` : undefined} />
            <Stat label="Stalled" value={k.tasks_stalled} accent={k.tasks_stalled ? "#EA580C" : undefined} />
            <Stat label="Cost (actual / earned)" value={fmtMoney(k.actual_cost)} sub={`earned ${fmtMoney(k.earned_value)} · budget ${fmtMoney(k.planned_cost_total)}${k.cpi !== null ? ` · CPI ${k.cpi}` : ""}`} />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Progress S-curve (planned vs actual %)" className="lg:col-span-2">
              <div className="h-72 p-3">
                <ResponsiveContainer>
                  <LineChart data={d.s_curve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tickFormatter={fmtShort} fontSize={11} minTickGap={24} />
                    <YAxis domain={[0, 100]} unit="%" fontSize={11} width={40} />
                    <Tooltip labelFormatter={(l) => fmtDate(String(l))} formatter={(v) => `${v}%`} />
                    <Legend />
                    <ReferenceLine x={d.s_curve.reduce((best, p) => (p.date <= date ? p.date : best), d.s_curve[0]?.date)} stroke="#8b5cf6" strokeDasharray="4 2" />
                    <Line type="monotone" dataKey="planned" name="Planned" stroke="#64748b" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="actual" name="Actual" stroke="#2563eb" strokeWidth={2.5} dot={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title="Tasks by status">
              <div className="h-72 p-3">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                      {pie.map((p) => (
                        <Cell key={p.name} fill={p.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card title="Elements by floor and status">
            <div className="h-72 p-3">
              <ResponsiveContainer>
                <BarChart data={d.by_level} layout="vertical" margin={{ left: 30 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" fontSize={11} />
                  <YAxis type="category" dataKey="level" fontSize={11} width={80} />
                  <Tooltip />
                  <Legend />
                  {STATUS_ORDER.map((s) => (
                    <Bar key={s} dataKey={s} name={d.statuses[s].label} stackId="a" fill={d.statuses[s].color} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title={`Needs attention (${d.attention.length})`}>
              <ul className="divide-y divide-slate-100">
                {d.attention.map((t) => (
                  <li key={t.task_code} className="px-4 py-3">
                    <Link href={`/constructions/${code}?task=${encodeURIComponent(t.task_code)}&date=${date}`} className="block hover:underline">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          <span className="font-mono text-xs text-slate-500">{t.task_code}</span> {t.task_name}
                        </span>
                        <StatusBadge label={t.state.label} color={t.state.color} />
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{t.state.text}</p>
                      {t.contractor && <p className="text-xs text-slate-400">{t.contractor}</p>}
                    </Link>
                  </li>
                ))}
                {d.attention.length === 0 && <li className="px-4 py-6 text-center text-sm text-green-700">Nothing delayed or stalled.</li>}
              </ul>
            </Card>
            <Card title="Starting in the next 14 days">
              <ul className="divide-y divide-slate-100">
                {d.upcoming.map((t) => (
                  <li key={t.task_code} className="flex items-center justify-between px-4 py-3 text-sm">
                    <span>
                      <span className="font-mono text-xs text-slate-500">{t.task_code}</span> {t.task_name}
                    </span>
                    <span className="text-xs text-slate-500">{fmtDate(t.planned_start)}</span>
                  </li>
                ))}
                {d.upcoming.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">No tasks starting soon.</li>}
              </ul>
            </Card>
          </div>
        </>
      )}
    </main>
  );
}
