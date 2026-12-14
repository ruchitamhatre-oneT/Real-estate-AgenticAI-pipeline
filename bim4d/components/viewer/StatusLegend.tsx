"use client";

import type { Status, StatusMeta } from "@/bim4d/types/status.types";
import { STATUS_ORDER } from "@/bim4d/lib/status";
import { Dot } from "@/bim4d/components/ui";
import { cn } from "@/bim4d/lib/cn";

interface Props {
  meta: Record<Status, StatusMeta>;
  counts: Record<Status, number>;
  active: Status | null;
  onToggle: (s: Status | null) => void;
}

/** Legend with element counts. Clicking a status selects all its elements. */
export function StatusLegend({ meta, counts, active, onToggle }: Props) {
  return (
    <div className="absolute bottom-3 left-3 z-10 rounded-lg border border-slate-200 bg-white/95 p-2 text-xs shadow-sm backdrop-blur">
      <div className="mb-1 px-1 font-semibold text-slate-500">Elements by status</div>
      {STATUS_ORDER.map((s) => (
        <button
          key={s}
          onClick={() => onToggle(active === s ? null : s)}
          disabled={!counts[s]}
          className={cn("flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left hover:bg-slate-100 disabled:opacity-40", active === s && "bg-slate-100 ring-1 ring-slate-300")}
        >
          <Dot color={meta[s]?.color ?? "#ccc"} />
          <span className="flex-1 text-slate-700">{meta[s]?.label ?? s}</span>
          <span className="tabular-nums text-slate-500">{counts[s] ?? 0}</span>
        </button>
      ))}
    </div>
  );
}
