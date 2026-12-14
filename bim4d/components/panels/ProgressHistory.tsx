import type { HistoryItem } from "@/bim4d/types/status.types";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { fmtNumber } from "@/lib/format";
import { cn } from "@/bim4d/lib/cn";

export function ProgressHistory({ items }: { items: HistoryItem[] }) {
  if (!items.length) return <p className="text-xs text-slate-400">No progress reported yet.</p>;
  return (
    <ol className="relative space-y-2 border-l border-slate-200 pl-3">
      {items.map((h) => (
        <li key={h.report_date} className={cn("text-xs", h.after_as_of && "opacity-40")}>
          <span className="absolute -left-[5px] mt-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500" />
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-slate-700">{fmtDate(h.report_date)}</span>
            <span className="tabular-nums font-semibold text-slate-800">{h.percent_complete}%</span>
          </div>
          {h.remarks && <p className="text-slate-600">{h.remarks}</p>}
          <p className="text-slate-400">
            {h.reported_by}
            {h.actual_cost !== null ? ` · cost ${fmtNumber(h.actual_cost, 0)}` : ""}
            {h.after_as_of ? " · after selected date" : ""}
          </p>
          {h.source && (
            <p className="text-slate-400" title={h.source.imported_at ? `Imported ${fmtDateTime(h.source.imported_at)}` : undefined}>
              from {h.source.kind} v{h.source.version} · {h.source.file}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
