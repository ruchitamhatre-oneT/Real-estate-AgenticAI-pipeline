"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Pause, Play, SkipBack } from "lucide-react";
import { addDays, diffDays, fmtDate, fmtMonth } from "@/bim4d/lib/dates";
import type { Status, StatusMeta } from "@/bim4d/types/status.types";
import { STATUS_ORDER } from "@/bim4d/lib/status";
import { Dot } from "@/bim4d/components/ui";

interface Props {
  start: string;
  end: string;
  today: string;
  value: string;
  onChange: (d: string) => void;
  taskCounts: Record<Status, number>;
  meta: Record<Status, StatusMeta>;
}

const SPEEDS = [1, 3, 7];

export function TimelineSlider({ start, end, today, value, onChange, taskCounts, meta }: Props) {
  const total = Math.max(1, diffDays(end, start));
  const idx = Math.min(total, Math.max(0, diffDays(value, start)));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(3);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      const next = addDays(valueRef.current, speed);
      if (diffDays(next, end) > 0) {
        onChange(end);
        setPlaying(false);
      } else {
        onChange(next);
      }
    }, 120);
    return () => clearInterval(t);
  }, [playing, speed, end, onChange]);

  const months = useMemo(() => {
    const out: { label: string; pct: number }[] = [];
    let d = `${start.slice(0, 7)}-01`;
    if (diffDays(d, start) < 0) d = addDays(`${addDays(d, 32).slice(0, 7)}-01`, 0);
    while (diffDays(d, end) <= 0) {
      out.push({ label: fmtMonth(d), pct: (diffDays(d, start) / total) * 100 });
      d = `${addDays(d, 32).slice(0, 7)}-01`;
    }
    return out;
  }, [start, end, total]);

  const todayPct = (Math.min(total, Math.max(0, diffDays(today, start))) / total) * 100;
  const isFuture = diffDays(value, today) > 0;

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              if (!playing && diffDays(value, end) >= 0) onChange(start);
              setPlaying((p) => !p);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white hover:bg-brand-700"
            title={playing ? "Pause" : "Play construction sequence"}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button onClick={() => onChange(start)} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="Go to project start">
            <SkipBack className="h-4 w-4" />
          </button>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-7 rounded border border-slate-200 text-xs" title="Days per step">
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s} day{s > 1 ? "s" : ""}/step
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <input type="date" value={value} min={start} max={end} onChange={(e) => e.target.value && onChange(e.target.value)} className="h-8 rounded border border-slate-200 px-2 text-sm" />
          <span className="text-sm font-semibold text-slate-800">{fmtDate(value)}</span>
          {isFuture && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-xs text-violet-700">planned (future)</span>}
          <button onClick={() => onChange(today)} className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50">
            Today
          </button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="font-medium text-slate-500">Tasks:</span>
          {STATUS_ORDER.filter((s) => s !== "no_link" && taskCounts[s]).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <Dot color={meta[s].color} className="h-2 w-2" /> {taskCounts[s]} {meta[s].label.toLowerCase()}
            </span>
          ))}
        </div>
      </div>
      <div className="relative mt-2 pb-4">
        <input type="range" className="timeline w-full" min={0} max={total} value={idx} onChange={(e) => onChange(addDays(start, Number(e.target.value)))} aria-label="Timeline" />
        <div className="pointer-events-none absolute top-0 h-3 w-0.5 bg-red-500" style={{ left: `calc(${todayPct}% )` }} title="Today" />
        <div className="pointer-events-none absolute left-0 right-0 top-4 h-4 text-[10px] text-slate-400">
          {months.map((m) => (
            <span key={m.label} className="absolute -translate-x-1/2" style={{ left: `${m.pct}%` }}>
              {m.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
