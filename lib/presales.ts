// Pre-Sales metrics from the real gold views:
// re_inventory_summary, re_sales_funnel, re_sales_monthly.
import { sum } from "./format";
import type { Row } from "./types";

const monthLabel = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

export interface ProjectSales {
  id: string;
  name: string;
  city: string;
  total: number;
  sold: number;
  available: number;
  blocked: number;
  gdv: number;
  soldValue: number;
  absorptionPct: number;
}

export function buildPreSales({ inventory, funnel, monthly }: { inventory: Row[]; funnel: Row[]; monthly: Row[] }) {
  // Inventory: one row per project x unit type. Roll up per project.
  const byProject = new Map<string, Omit<ProjectSales, "absorptionPct">>();
  for (const r of inventory) {
    const p = byProject.get(r.re_project_id) || {
      id: r.re_project_id, name: r.project_name, city: r.city,
      total: 0, sold: 0, available: 0, blocked: 0, gdv: 0, soldValue: 0,
    };
    p.total += r.total_units || 0;
    p.sold += r.units_sold || 0;
    p.available += r.units_available || 0;
    p.blocked += r.units_blocked || 0;
    p.gdv += r.gdv_sar || 0;
    p.soldValue += r.sold_value_sar || 0;
    byProject.set(r.re_project_id, p);
  }
  const projects = [...byProject.values()]
    .map((p) => ({ ...p, absorptionPct: p.total ? (p.sold / p.total) * 100 : 0 }))
    .sort((a, b) => b.absorptionPct - a.absorptionPct);

  const totalUnits = sum(inventory, "total_units");
  const unitsSold = sum(inventory, "units_sold");
  const soldValue = sum(inventory, "sold_value_sar");

  // Funnel: stage totals across all months, sources and agents.
  const leads = sum(funnel, "leads");
  const stages = ([
    ["Leads", leads],
    ["Qualified", sum(funnel, "qualified")],
    ["Site Visits", sum(funnel, "site_visit")],
    ["Negotiations", sum(funnel, "negotiation")],
    ["Bookings", sum(funnel, "booked")],
  ] as [string, number][]).map(([label, value]) => ({ label, value, pct: leads ? (value / leads) * 100 : 0 }));

  // Monthly bookings with a running total.
  const months = new Map<string, { key: string; value: number; cancelled: number; units: number }>();
  for (const r of monthly) {
    const m = months.get(r.booking_month) || { key: r.booking_month, value: 0, cancelled: 0, units: 0 };
    m.value += r.booking_value_sar || 0;
    m.cancelled += r.cancelled_value_sar || 0;
    m.units += r.units_sold || 0;
    months.set(r.booking_month, m);
  }
  let running = 0;
  const trend = [...months.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((m) => {
      running += m.value;
      return { month: monthLabel(m.key), value: m.value, cancelled: m.cancelled, cumulative: running };
    });

  return {
    kpis: {
      projects: projects.length,
      totalUnits,
      unitsSold,
      unitsAvailable: sum(inventory, "units_available"),
      unitsBlocked: sum(inventory, "units_blocked"),
      soldValue,
      gdv: sum(inventory, "gdv_sar"),
      avgPrice: unitsSold ? soldValue / unitsSold : null,
      absorptionPct: totalUnits ? (unitsSold / totalUnits) * 100 : 0,
      leadToBookingPct: leads ? (stages[4].value / leads) * 100 : 0,
      lost: sum(funnel, "lost"),
    },
    projects,
    stages,
    trend,
  };
}
