import type { Row } from "./types";

type Num = number | null | undefined;

/** Number from an Athena cell; empty values -> null. */
export const toNumber = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

/** Round to `d` decimals. */
export const round = (n: number, d = 2): number => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

/** "—" for missing values, else the value as text. */
export const orDash = (v: unknown): string => (v == null || v === "" ? "—" : String(v));

export function sar(n: Num): string {
  if (n === null || n === undefined) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return `SAR ${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `SAR ${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `SAR ${(n / 1e3).toFixed(0)}K`;
  return `SAR ${n.toFixed(0)}`;
}

/** Plain number with thousands separators; "—" for missing values. */
export const fmtNumber = (n: Num, d = 1): string =>
  n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d });

export const pct = (n: Num, d = 1): string => (n === null || n === undefined ? "—" : `${n.toFixed(d)}%`);

export const sum = (rows: Row[], key: string): number => rows.reduce((s, r) => s + (r[key] || 0), 0);

export function weightedProgress(rows: Row[], col: string): number {
  const total = sum(rows, "budget_sar");
  if (!total) return 0;
  return rows.reduce((s, r) => s + (r[col] || 0) * (r.budget_sar || 0), 0) / total;
}

/** Group rows by a key and sum a value column. Returns [{ name, value }] sorted high to low. */
export function groupSum(rows: Row[], groupKey: string, valueKey: string): { name: string; value: number }[] {
  const m = new Map<string, number>();
  rows.forEach((r) => m.set(r[groupKey], (m.get(r[groupKey]) || 0) + (r[valueKey] || 0)));
  return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

/** Short axis label: 1500000000 -> "1.5B". */
export function short(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(0)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return `${n}`;
}

/** Cost overrun: actual cost vs earned value, in percent. Positive means over cost. */
export const costOverrunPct = (r: Row): number =>
  r.earned_value_sar ? ((r.actual_cost_sar - r.earned_value_sar) / r.earned_value_sar) * 100 : 0;

export const signed = (n: number, d = 1, unit = "%"): string => `${n > 0 ? "+" : ""}${n.toFixed(d)}${unit}`;

export const byId = (a: Row, b: Row): number => a.project_id.localeCompare(b.project_id);

export const STATUS_COLOR: Record<string, string> = { "On Track": "#22c3a6", "At Risk": "#f5a623", Delayed: "#ef5350" };
