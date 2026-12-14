export function sar(n) {
  if (n === null || n === undefined) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return `SAR ${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `SAR ${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `SAR ${(n / 1e3).toFixed(0)}K`;
  return `SAR ${n.toFixed(0)}`;
}

export const pct = (n, d = 1) => (n === null || n === undefined ? "—" : `${n.toFixed(d)}%`);

export const sum = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);

export function weightedProgress(rows, col) {
  const total = sum(rows, "budget_sar");
  if (!total) return 0;
  return rows.reduce((s, r) => s + (r[col] || 0) * (r.budget_sar || 0), 0) / total;
}

/** Group rows by a key and sum a value column. Returns [{ name, value }] sorted high to low. */
export function groupSum(rows, groupKey, valueKey) {
  const m = new Map();
  rows.forEach((r) => m.set(r[groupKey], (m.get(r[groupKey]) || 0) + (r[valueKey] || 0)));
  return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

/** Short axis label: 1500000000 -> "1.5B". */
export function short(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(0)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return `${n}`;
}

/** Cost overrun: actual cost vs earned value, in percent. Positive means over cost. */
export const costOverrunPct = (r) =>
  r.earned_value_sar ? ((r.actual_cost_sar - r.earned_value_sar) / r.earned_value_sar) * 100 : 0;

export const signed = (n, d = 1, unit = "%") => `${n > 0 ? "+" : ""}${n.toFixed(d)}${unit}`;

export const byId = (a, b) => a.project_id.localeCompare(b.project_id);

export const STATUS_COLOR = { "On Track": "#22c3a6", "At Risk": "#f5a623", Delayed: "#ef5350" };
