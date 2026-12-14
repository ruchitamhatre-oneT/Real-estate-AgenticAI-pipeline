import { getView } from "@/lib/athena";
import { buildPreSales } from "@/lib/presales";
import { buildBookingVsCollection, buildCollections, buildPossessions } from "@/lib/postsales";
import { pct, sar, weightedProgress } from "@/lib/format";
import { Card, ErrorBox, FunnelBars, Kpi, ProgressBar, StatusPill } from "@/components/ui";
import { AgeingChart, HealthDonut, TrendChart } from "@/components/charts";
import { fourdIds } from "@/lib/fourd";
import { loaded } from "@/lib/types";
import Directory from "./Directory";

export const dynamic = "force-dynamic"; // read live data, not at build time

const monthYear = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "—";

export default async function Overview() {
  const [sc, inv, fun, mon, inst, col, pos] = await Promise.all([
    getView("con_project_scorecard"),
    getView("re_inventory_summary"),
    getView("re_sales_funnel"),
    getView("re_sales_monthly"),
    getView("re_installments"),
    getView("re_collections_monthly"),
    getView("re_possessions"),
  ]);
  const r = loaded(sc, inv, fun, mon, inst, col, pos);
  if (!r.rows) return <><h1>Portfolio Overview</h1><ErrorBox message={r.error} /></>;
  const [rows, invRows, funRows, monRows, instRows, colRows, posRows] = r.rows;

  const pre = buildPreSales({ inventory: invRows, funnel: funRows, monthly: monRows });
  const coll = buildCollections(instRows, pre.kpis.soldValue);
  const trend = buildBookingVsCollection(monRows, colRows);
  const possessions = buildPossessions(posRows, invRows).upcoming.slice(0, 5);

  const atRisk = rows.filter((r) => r.health_status !== "On Track").length;
  const inProgress = rows.filter((r) => r.status === "In Progress").length;
  const top5 = [...rows].sort((a, b) => b.actual_progress_pct - a.actual_progress_pct).slice(0, 5);

  return (
    <>
      <h1>Portfolio Overview</h1>
      <div className="grid g6">
        <Kpi label="Total Projects" value={rows.length} sub={`${inProgress} in progress`} />
        <Kpi label="Bookings (Value)" value={sar(pre.kpis.soldValue)} tone="blue" sub={`${pre.kpis.projects} sellable projects`} />
        <Kpi label="Collections" value={sar(coll.collected)} tone="green" sub={`${pct(coll.pctOfBookings, 0)} of bookings`} />
        <Kpi label="Outstanding" value={sar(coll.outstanding)} tone="amber" sub="Across ageing buckets" />
        <Kpi
          label="Construction Progress"
          value={pct(weightedProgress(rows, "actual_progress_pct"))}
          sub={`Planned ${pct(weightedProgress(rows, "planned_progress_pct"))}`}
        />
        <Kpi label="Projects At Risk" value={atRisk} tone="red" sub="At Risk + Delayed" />
      </div>

      <div className="grid" style={{ gridTemplateColumns: "1fr 1.6fr 1fr" }}>
        <Card title="Portfolio Sales Funnel (YTD)"><FunnelBars stages={pre.stages} /></Card>
        <Card title="Booking vs Collection Trend"><TrendChart data={trend} /></Card>
        <Card title="Project Health Summary"><HealthDonut rows={rows} /></Card>
      </div>

      <div className="grid g3">
        <Card title="Top 5 Projects by Progress">
          {top5.map((p) => (
            <div key={p.project_id} style={{ marginBottom: 12 }}>
              <div className="row" style={{ marginBottom: 4 }}>
                <strong>{p.project_name}</strong><StatusPill status={p.health_status} />
              </div>
              <ProgressBar value={p.actual_progress_pct} status={p.health_status} />
            </div>
          ))}
        </Card>
        <Card title="Outstanding Ageing (SAR)"><AgeingChart data={coll.ageing} /></Card>
        <Card title="Upcoming Possessions">
          {possessions.map((p) => (
            <div key={p.id} className="poss-row">
              <span>
                <strong>{p.name}</strong>
                <div style={{ color: "#8b95a8", fontSize: 12 }}>{p.city}</div>
              </span>
              <span>{monthYear(p.next)}</span>
            </div>
          ))}
        </Card>
      </div>

      <Directory rows={rows} fourd={fourdIds()} />
    </>
  );
}
