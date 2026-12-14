"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Status, StatusMeta, TimelineTask } from "@/bim4d/types/status.types";
import type { StatusAt } from "@/bim4d/features/viewer/hooks/useViewerData";
import { STATUS_ORDER } from "@/bim4d/lib/status";
import { fmtShort } from "@/bim4d/lib/dates";
import { Dot, ProgressBar } from "@/bim4d/components/ui";
import { cn } from "@/bim4d/lib/cn";

interface Props {
  tasks: TimelineTask[];
  statusAt: Map<string, StatusAt>;
  meta: Record<Status, StatusMeta>;
  selectedTask: string | null;
  onSelect: (code: string) => void;
}

export function TaskListPanel({ tasks, statusAt, meta, selectedTask, onSelect }: Props) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Status | "all">("all");
  const [showInactive, setShowInactive] = useState(false);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return tasks.filter((t) => {
      if (!showInactive && !t.in_current_schedule) return false;
      if (filter !== "all" && statusAt.get(t.task_code)?.status !== filter) return false;
      if (!term) return true;
      return `${t.task_code} ${t.task_name} ${t.contractor} ${t.wbs}`.toLowerCase().includes(term);
    });
  }, [tasks, q, filter, statusAt, showInactive]);

  const inactive = tasks.filter((t) => !t.in_current_schedule).length;

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="space-y-2 border-b border-slate-100 p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Schedule tasks</h2>
          <span className="text-xs text-slate-400">{list.length}</span>
        </div>
        <div className="relative">
          <Search className="absolute left-2 top-2 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code, name, contractor" className="h-8 w-full rounded-md border border-slate-200 pl-8 pr-2 text-xs" />
        </div>
        <div className="flex flex-wrap gap-1">
          <button onClick={() => setFilter("all")} className={cn("rounded-full px-2 py-0.5 text-[11px]", filter === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600")}>
            All
          </button>
          {STATUS_ORDER.filter((s) => s !== "no_link").map((s) => (
            <button
              key={s}
              onClick={() => setFilter(filter === s ? "all" : s)}
              className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]", filter === s ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600")}
            >
              <Dot color={meta[s].color} className="h-2 w-2" />
              {meta[s].label}
            </button>
          ))}
        </div>
        {inactive > 0 && (
          <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> show {inactive} task(s) not in current schedule
          </label>
        )}
      </div>
      <ul className="scroll-thin flex-1 overflow-y-auto">
        {list.map((t) => {
          const st = statusAt.get(t.task_code) ?? { status: "not_started" as Status, pct: 0 };
          const m = meta[st.status];
          return (
            <li key={t.task_code}>
              <button
                onClick={() => onSelect(t.task_code)}
                className={cn(
                  "w-full border-b border-slate-100 px-3 py-2 text-left hover:bg-slate-50",
                  selectedTask === t.task_code && "bg-amber-50 ring-1 ring-inset ring-amber-300",
                  !t.in_current_schedule && "opacity-60",
                )}
              >
                <div className="flex items-center gap-2">
                  <Dot color={m.color} />
                  <span className="font-mono text-[11px] text-slate-500">{t.task_code}</span>
                  <span className="ml-auto text-[11px] text-slate-400">{t.element_count} el.</span>
                </div>
                <div className="mt-0.5 truncate text-sm font-medium text-slate-800">{t.task_name}</div>
                <div className="mt-1 flex items-center gap-2">
                  <ProgressBar value={st.pct} color={m.color} className="h-1.5" />
                  <span className="w-9 text-right text-[11px] tabular-nums text-slate-600">{Math.round(st.pct)}%</span>
                </div>
                <div className="mt-0.5 flex justify-between text-[11px] text-slate-400">
                  <span>
                    {fmtShort(t.planned_start)} → {fmtShort(t.planned_end)}
                  </span>
                  <span style={{ color: m.color }} className="font-medium">
                    {m.label}
                  </span>
                </div>
              </button>
            </li>
          );
        })}
        {list.length === 0 && <li className="p-6 text-center text-xs text-slate-400">No tasks match.</li>}
      </ul>
    </aside>
  );
}
