import { getView } from "@/lib/athena";
import { buildPreSales } from "@/lib/presales";
import { pct, sar } from "@/lib/format";
import { Card, ErrorBox, FunnelBars, Kpi } from "@/components/ui";
import { BookingTrend, ColumnBar, Gauge, UnitsDonut } from "@/components/charts";
import { loaded } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PreSales() {
  const [inv, fun, mon] = await Promise.all([
    getView("re_inventory_summary"),
    getView("re_sales_funnel"),
    getView("re_sales_monthly"),
  ]);
  const r = loaded(inv, fun, mon);
  if (!r.rows) return <><h1>Pre-Sales</h1><ErrorBox message={r.error} /></>;
  const [inventory, funnel, monthly] = r.rows;

  const { kpis: k, projects, stages, trend } = buildPreSales({
    inventory, funnel, monthly,
  });

  return (
    <>
      <h1>Pre-Sales</h1>
      <div className="grid g6">
        <Kpi label="Sellable Projects" value={k.projects} tone="blue" />
        <Kpi label="Total Units" value={k.totalUnits.toLocaleString("en-US")} />
        <Kpi label="Units Sold" value={k.unitsSold.toLocaleString("en-US")} tone="blue" sub={`${pct(k.absorptionPct)} of stock`} />
        <Kpi label="Bookings Value" value={sar(k.soldValue)} tone="green" />
        <Kpi label="GDV (Total Sellable Value)" value={sar(k.gdv)} />
        <Kpi label="Average Selling Price" value={k.avgPrice === null ? "—" : sar(k.avgPrice)} sub="Per unit sold" tone="amber" />
      </div>

      <div className="grid g3">
        <Card title="Units Sold vs Unsold">
          <UnitsDonut
            data={[
              { name: "Sold", value: k.unitsSold, color: "#4f8cff" },
              { name: "Available", value: k.unitsAvailable, color: "#22c3a6" },
              { name: "Blocked", value: k.unitsBlocked, color: "#f5a623" },
            ]}
          />
        </Card>
        <Card title="Inventory Absorption Rate">
          <Gauge value={k.absorptionPct} label="Units sold / total units" />
        </Card>
        <Card title="Sales Funnel Conversion">
          <FunnelBars stages={stages} />
          <div style={{ color: "#8b95a8", fontSize: 12 }}>
            Lead-to-booking {pct(k.leadToBookingPct)} · {k.lost.toLocaleString("en-US")} leads lost
          </div>
        </Card>
      </div>

      <div className="grid g2">
        <Card title="Booking Value Trend by Month"><BookingTrend data={trend} /></Card>
        <Card title="Available Units by Development">
          <ColumnBar data={[...projects].sort((a, b) => b.available - a.available).map((p) => ({ name: p.name, value: p.available }))} />
        </Card>
      </div>

      <Card title="Sellable Projects: Absorption">
        {projects.map((p) => (
          <div key={p.id} className="row" style={{ gap: 16 }}>
            <span style={{ minWidth: 190 }}><strong>{p.name}</strong><div style={{ color: "#8b95a8", fontSize: 12 }}>{p.city}</div></span>
            <div className="bar" style={{ flex: 1 }}>
              <div className="track"><div className="fill" style={{ width: `${Math.min(100, p.absorptionPct)}%`, background: "#4f8cff" }} /></div>
              <span>{p.absorptionPct.toFixed(1)}%</span>
            </div>
            <span style={{ minWidth: 90, textAlign: "right", color: "#8b95a8" }}>{p.sold}/{p.total} units</span>
          </div>
        ))}
      </Card>
    </>
  );
}
