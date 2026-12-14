"use client";

import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AGEING_COLORS = ["#22c3a6", "#f5a623", "#e8893a", "#ef5350"];

export function TrendChart({ data }) {
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <ComposedChart data={data}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="month" {...AXIS} />
          <YAxis yAxisId="l" tickFormatter={short} {...AXIS} />
          <YAxis yAxisId="r" orientation="right" domain={[0, 100]} unit="%" {...AXIS} />
          <Tooltip {...TIP} formatter={(v, name) => (name === "Collection rate" ? `${v.toFixed(0)}%` : `SAR ${short(v)}`)} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="l" dataKey="bookings" name="Bookings (cumulative)" fill="#4f8cff" radius={[3, 3, 0, 0]} />
          <Line yAxisId="r" dataKey="rate" name="Collection rate" stroke="#a78bfa" strokeWidth={2} dot={{ r: 2 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AgeingChart({ data }) {
  return (
    <div style={{ height: 230 }}>
      <ResponsiveContainer>
        <BarChart data={data}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="label" {...AXIS} />
          <YAxis tickFormatter={short} {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `SAR ${short(v)}`} />
          <Bar dataKey="value" radius={[3, 3, 0, 0]}>
            {data.map((d, i) => <Cell key={d.label} fill={AGEING_COLORS[i]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
import { STATUS_COLOR, byId, short } from "@/lib/format";

const AXIS = { stroke: "#5b667a", fontSize: 11 };
const TIP = { contentStyle: { background: "#0f1626", border: "1px solid #1f2a40", borderRadius: 8 }, cursor: { fill: "#ffffff08" } };

export function HealthDonut({ rows }) {
  const data = ["On Track", "At Risk", "Delayed"].map((s) => ({
    name: s,
    value: rows.filter((r) => r.health_status === s).length,
  }));
  return (
    <>
      <div style={{ height: 190 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={55} outerRadius={85} stroke="none">
              {data.map((d) => <Cell key={d.name} fill={STATUS_COLOR[d.name]} />)}
            </Pie>
            <Tooltip {...TIP} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      {data.map((d) => (
        <div key={d.name} className="row" style={{ marginBottom: 4 }}>
          <span><span style={{ color: STATUS_COLOR[d.name] }}>●</span> {d.name}</span>
          <strong>{d.value} ({Math.round((d.value / rows.length) * 100)}%)</strong>
        </div>
      ))}
    </>
  );
}

export function PlannedVsActual({ rows }) {
  const data = [...rows].sort(byId).map((r) => ({ id: r.project_id, planned: r.planned_progress_pct, actual: r.actual_progress_pct }));
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <BarChart data={data} barGap={2}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="id" {...AXIS} />
          <YAxis domain={[0, 100]} unit="%" {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `${v.toFixed(1)}%`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="planned" name="Planned" fill="#4b5563" radius={[3, 3, 0, 0]} />
          <Bar dataKey="actual" name="Actual" fill="#4f8cff" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Horizontal bars for [{ name, value }] with a money axis. */
export function HBar({ data, color = "#4f8cff", height = 240 }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 20 }}>
          <CartesianGrid stroke="#1f2a40" horizontal={false} />
          <XAxis type="number" tickFormatter={short} {...AXIS} />
          <YAxis type="category" dataKey="name" width={90} {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `SAR ${short(v)}`} />
          <Bar dataKey="value" fill={color} radius={[0, 3, 3, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BudgetVsCost({ rows }) {
  const data = [...rows].sort(byId).map((r) => ({ id: r.project_id, budget: r.budget_sar, cost: r.actual_cost_sar }));
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <BarChart data={data} barGap={2}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="id" {...AXIS} />
          <YAxis tickFormatter={short} {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `SAR ${short(v)}`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="budget" name="Budget" fill="#4b5563" radius={[3, 3, 0, 0]} />
          <Bar dataKey="cost" name="Actual cost" fill="#f5a623" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Half-circle gauge for a 0-100 value. */
export function Gauge({ value, label }) {
  const v = Math.max(0, Math.min(100, value));
  const data = [{ name: "value", v }, { name: "rest", v: 100 - v }];
  return (
    <div style={{ height: 190, position: "relative" }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="v" startAngle={180} endAngle={0} innerRadius={70} outerRadius={95} cy="85%" stroke="none">
            <Cell fill="#4f8cff" />
            <Cell fill="#1a2338" />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 14, textAlign: "center" }}>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{v.toFixed(1)}%</div>
        <div style={{ color: "#8b95a8", fontSize: 12 }}>{label}</div>
      </div>
    </div>
  );
}

/** Donut for [{ name, value, color }] with a center total and legend. */
export function UnitsDonut({ data }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <>
      <div style={{ height: 190, position: "relative" }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={55} outerRadius={85} stroke="none">
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip {...TIP} />
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{total.toLocaleString("en-US")}</div>
            <div style={{ color: "#8b95a8", fontSize: 11 }}>units</div>
          </div>
        </div>
      </div>
      {data.map((d) => (
        <div key={d.name} className="row" style={{ marginBottom: 4 }}>
          <span><span style={{ color: d.color }}>●</span> {d.name}</span>
          <strong>{d.value.toLocaleString("en-US")} ({total ? Math.round((d.value / total) * 100) : 0}%)</strong>
        </div>
      ))}
    </>
  );
}

/** Vertical bars for [{ name, value }] with plain counts. */
export function ColumnBar({ data, color = "#4f8cff", height = 260 }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ bottom: 30 }}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="name" interval={0} angle={-20} textAnchor="end" height={60} {...AXIS} />
          <YAxis {...AXIS} />
          <Tooltip {...TIP} />
          <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Monthly booking value bars with a cumulative line. */
export function BookingTrend({ data }) {
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <ComposedChart data={data}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="month" {...AXIS} />
          <YAxis yAxisId="l" tickFormatter={short} {...AXIS} />
          <YAxis yAxisId="r" orientation="right" tickFormatter={short} {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `SAR ${short(v)}`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar yAxisId="l" dataKey="value" name="Monthly bookings" fill="#4f8cff" radius={[3, 3, 0, 0]} />
          <Line yAxisId="r" dataKey="cumulative" name="Cumulative" stroke="#a78bfa" strokeWidth={2} dot={{ r: 2 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const monthLabel = (d) => (d ? String(d).slice(0, 7) : "");

/** Closing cash against the minimum cash requirement, by month. */
export function CashTrend({ data }) {
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <ComposedChart data={data}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="month" tickFormatter={monthLabel} {...AXIS} />
          <YAxis tickFormatter={short} {...AXIS} />
          <Tooltip {...TIP} labelFormatter={monthLabel} formatter={(v) => `SAR ${short(v)}`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="closing_cash_sar" name="Closing cash" fill="#4f8cff" radius={[3, 3, 0, 0]} />
          <Line dataKey="minimum_cash_required_sar" name="Minimum required" stroke="#ef5350" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Budget against actual by month for [{ month, budget, actual }]. */
export function CapexChart({ data }) {
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer>
        <BarChart data={data} barGap={2}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="month" tickFormatter={monthLabel} {...AXIS} />
          <YAxis tickFormatter={short} {...AXIS} />
          <Tooltip {...TIP} labelFormatter={monthLabel} formatter={(v) => `SAR ${short(v)}`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="budget" name="Budget" fill="#4b5563" radius={[3, 3, 0, 0]} />
          <Bar dataKey="actual" name="Actual" fill="#f5a623" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Planned against actual percent complete over time. Rows with future=true draw as a dashed projection. */
export function ProgressCurve({ data }) {
  return (
    <div style={{ height: 280 }}>
      <ResponsiveContainer>
        <ComposedChart data={data}>
          <CartesianGrid stroke="#1f2a40" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d) => String(d).slice(5, 10)} minTickGap={30} {...AXIS} />
          <YAxis domain={[0, 100]} unit="%" {...AXIS} />
          <Tooltip {...TIP} formatter={(v) => `${Number(v).toFixed(1)}%`} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="planned" name="Planned" stroke="#8b95a8" strokeWidth={2} dot={false} />
          <Line dataKey="actual" name="Actual" stroke="#4f8cff" strokeWidth={2} dot={false} />
          <Line dataKey="projected" name="Projection (no further progress)" stroke="#4f8cff" strokeDasharray="5 4" strokeWidth={2} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Stacked element counts per level for [{ level, completed, in_progress, delayed, stalled, late_start, not_started }]. */
export function LevelStack({ data }) {
  const parts = [
    ["completed", "Completed", "#22c3a6"],
    ["in_progress", "In progress", "#4f8cff"],
    ["delayed", "Delayed", "#ef5350"],
    ["stalled", "Stalled", "#e8893a"],
    ["late_start", "Late start", "#f5a623"],
    ["not_started", "Not started", "#4b5563"],
  ];
  return (
    <div style={{ height: 280 }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 10 }}>
          <CartesianGrid stroke="#1f2a40" horizontal={false} />
          <XAxis type="number" {...AXIS} />
          <YAxis type="category" dataKey="level" width={80} {...AXIS} />
          <Tooltip {...TIP} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {parts.map(([k, name, c]) => <Bar key={k} dataKey={k} name={name} stackId="a" fill={c} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
