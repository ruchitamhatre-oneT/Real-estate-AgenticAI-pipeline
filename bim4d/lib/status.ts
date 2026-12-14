import type { Segment, Status, StatusMeta } from "@/bim4d/types/status.types";

/** Display order in legends and filters. The rules themselves live in the backend only. */
export const STATUS_ORDER: Status[] = ["completed", "in_progress", "delayed", "stalled", "late_start", "not_started", "no_link"];

export const DEFAULT_STATUS_META: Record<Status, StatusMeta> = {
  completed: { label: "Completed", color: "#22C55E" },
  in_progress: { label: "In progress", color: "#3B82F6" },
  delayed: { label: "Delayed", color: "#EF4444" },
  stalled: { label: "Stalled", color: "#F97316" },
  late_start: { label: "Late start", color: "#F9A8D4" },
  not_started: { label: "Not started", color: "#9CA3AF" },
  no_link: { label: "No schedule link", color: "#E5E7EB" },
};

/** Look up the segment that applies on `date` (segments are sorted by `from`). */
export function segmentAt(segments: Segment[], date: string): Segment {
  if (!segments.length) return { from: date, status: "no_link", pct: 0 };
  let lo = 0;
  let hi = segments.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (segments[mid].from <= date) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found >= 0 ? segments[found] : { ...segments[0], status: "not_started", pct: 0 };
}
