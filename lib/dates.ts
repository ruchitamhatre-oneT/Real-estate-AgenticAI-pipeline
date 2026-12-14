/**
 * Calendar-date helpers on ISO date strings (YYYY-MM-DD), shared by the dashboard, the 4D server layer and the viewer.
 * All arithmetic is in UTC, so daylight-saving changes never shift a date.
 */
export const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-18" (or a longer timestamp) -> "2026-11-18"; empty values -> null. */
export const toIsoDate = (v: unknown): string | null => (v == null || v === "" ? null : String(v).slice(0, 10));

export const isIsoDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function toTime(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export const fromTime = (t: number): string => new Date(t).toISOString().slice(0, 10);

export const addDays = (iso: string, n: number): string => fromTime(toTime(iso) + n * DAY_MS);

/** Whole days from b to a (a - b). */
export const diffDays = (a: string, b: string): number => Math.round((toTime(a) - toTime(b)) / DAY_MS);

/** "18 Nov 2026"; `empty` for missing values. */
export function fmtDate(iso?: string | null, empty = "-"): string {
  if (!iso) return empty;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}

/** "18 Nov" */
export function fmtShort(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** "Nov 26" (month axis labels) */
export function fmtMonth(iso: string): string {
  const [y, m] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

/** "November 2026"; "—" for missing values. */
export const fmtMonthYear = (iso: string | null | undefined): string =>
  iso ? new Date(toTime(iso)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "—";

/** "2026-11-18"; "—" for missing values (tables). */
export const isoOrDash = (v: unknown): string => toIsoDate(v) ?? "—";

/** "2026-11"; "" for missing values (chart axes). */
export const yearMonth = (v: unknown): string => (v ? String(v).slice(0, 7) : "");

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
