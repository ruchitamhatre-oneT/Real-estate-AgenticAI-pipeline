// Post-sales metrics from real gold views:
// re_installments, re_collections_monthly, re_possessions, re_inventory_summary,
// re_sales_monthly, con_hse_quality, con_project_scorecard.
import { sum } from "./format";
import type { Row } from "./types";

const monthLabel = (d: string) =>
  new Date(d).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

/** re_project_id -> { name, city, constructionId } from the inventory view. */
export function projectMap(inventory: Row[]) {
  const m = new Map<string, { id: string; name: string; city: string; constructionId: string }>();
  for (const r of inventory) {
    if (!m.has(r.re_project_id)) {
      m.set(r.re_project_id, { id: r.re_project_id, name: r.project_name, city: r.city, constructionId: r.construction_project_id });
    }
  }
  return m;
}

const BUCKETS = ["1-30", "31-60", "61-90", "90+"];

export function buildCollections(installments: Row[], bookingsValue: number) {
  const due = installments.filter((r) => r.is_due);
  const collected = sum(installments, "collected_amount_sar");
  const dueToDate = sum(due, "due_amount_sar");
  const outstanding = sum(due, "outstanding_sar");
  const ageing = BUCKETS.map((b) => ({
    label: `${b} Days`,
    value: sum(due.filter((r) => r.ageing_bucket === b), "outstanding_sar"),
  }));
  return {
    collected,
    outstanding,
    dueToDate,
    collectionRatePct: dueToDate ? (collected / dueToDate) * 100 : 0,
    pctOfBookings: bookingsValue ? (collected / bookingsValue) * 100 : 0,
    overdue90: ageing[3].value,
    ageing,
  };
}

/** Per project: pending handovers (soonest first) and projects already handed over. */
export interface ProjectPossession {
  id: string;
  name: string;
  city: string;
  pending: number;
  handed: number;
  /** soonest forecast possession date of a pending unit */
  next: string | null;
  /** latest actual handover date */
  handedOn: string | null;
}

export function buildPossessions(possessions: Row[], inventory: Row[]) {
  const names = projectMap(inventory);
  const by = new Map<string, Omit<ProjectPossession, "name" | "city">>();
  for (const r of possessions) {
    const p = by.get(r.re_project_id) || { id: r.re_project_id, pending: 0, handed: 0, next: null, handedOn: null };
    if (r.handover_status === "Handed Over") {
      p.handed += 1;
      if (r.actual_handover_date && (!p.handedOn || r.actual_handover_date > p.handedOn)) p.handedOn = r.actual_handover_date;
    } else {
      p.pending += 1;
      if (r.forecast_possession_date && (!p.next || r.forecast_possession_date < p.next)) p.next = r.forecast_possession_date;
    }
    by.set(r.re_project_id, p);
  }
  const all: ProjectPossession[] = [...by.values()].map((p) => ({ ...p, name: names.get(p.id)?.name ?? p.id, city: names.get(p.id)?.city ?? "" }));
  return {
    upcoming: all.filter((p) => p.pending > 0).sort((a, b) => (a.next ?? "").localeCompare(b.next ?? "")),
    handedOver: all.filter((p) => p.pending === 0),
  };
}

/** Cumulative bookings (bars) and cumulative collection rate (line), month by month. */
export function buildBookingVsCollection(monthly: Row[], collections: Row[]) {
  const book = new Map<string, number>();
  monthly.forEach((r) => book.set(r.booking_month, (book.get(r.booking_month) || 0) + (r.booking_value_sar || 0)));
  const coll = new Map<string, number>();
  collections.forEach((r) => coll.set(r.receipt_month, (coll.get(r.receipt_month) || 0) + (r.collected_sar || 0)));
  const months = [...new Set([...book.keys(), ...coll.keys()])].sort();
  let cb = 0;
  let cc = 0;
  return months.map((m) => {
    cb += book.get(m) || 0;
    cc += coll.get(m) || 0;
    return { month: monthLabel(m), bookings: cb, collections: cc, rate: cb ? (cc / cb) * 100 : 0 };
  });
}

/** Handover snags per sellable project, linked to its construction project. */
export interface ProjectSnags {
  id: string;
  name: string;
  city: string;
  handoverSnags: number | null;
  openSnags: number | null;
  avgDaysOpen: number | null;
  health: string | null;
}

export function buildSnags(hse: Row[], inventory: Row[], scorecard: Row[]): ProjectSnags[] {
  const hseBy = new Map(hse.map((r) => [r.project_id as string, r]));
  const scBy = new Map(scorecard.map((r) => [r.project_id as string, r]));
  return [...projectMap(inventory).values()].map((p) => {
    const h = hseBy.get(p.constructionId);
    return {
      id: p.id,
      name: p.name,
      city: p.city,
      handoverSnags: h?.handover_snags ?? null,
      openSnags: h?.open_snags ?? null,
      avgDaysOpen: h?.avg_snag_days_open ?? null,
      health: scBy.get(p.constructionId)?.health_status ?? null,
    };
  });
}
