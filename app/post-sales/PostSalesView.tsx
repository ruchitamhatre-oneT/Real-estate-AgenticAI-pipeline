"use client";

import { useState } from "react";
import { sar, pct } from "@/lib/format";
import { Card, Kpi, ProgressBar, SampleBadge, StatusPill } from "@/components/ui";
import Tabs from "@/components/Tabs";
import { AgeingChart } from "@/components/charts";
import type { buildCollections, buildPossessions, ProjectSnags } from "@/lib/postsales";
import type { Feed, Row } from "@/lib/types";

const TABS = ["Collections", "Construction", "Possession", "Customer Service"] as const;
type Tab = (typeof TABS)[number];
const monthYear = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : "—";

interface Props {
  collections: ReturnType<typeof buildCollections>;
  construction: Row[];
  possessions: ReturnType<typeof buildPossessions>;
  snags: ProjectSnags[];
  /** optional: ticket summary per project (dummy feed) */
  tickets: Feed;
}

export default function PostSalesView({ collections: c, construction, possessions, snags, tickets }: Props) {
  const [tab, setTab] = useState<Tab>(TABS[0]);

  // Ticket summary per project from the dummy-fed gold view (optional).
  const tk = tickets.data ?? [];
  const ticketBy = new Map(tk.map((t) => [t.re_project_id as string, t]));
  const tkTotal = tk.reduce((s, t) => s + (t.tickets_total || 0), 0);
  const tkOpen = tk.reduce((s, t) => s + (t.open_tickets || 0), 0);
  const csatRows = tk.filter((t) => t.avg_csat != null);
  const csat = csatRows.length
    ? csatRows.reduce((s, t) => s + t.avg_csat * t.tickets_total, 0) / csatRows.reduce((s, t) => s + t.tickets_total, 0)
    : null;

  return (
    <>
      <h1>Post-Sales</h1>
      <Tabs tabs={TABS} active={tab} onChange={setTab} />

      {tab === "Collections" && (
        <>
          <div className="grid g4">
            <Kpi label="Total Collections" value={sar(c.collected)} tone="green" sub={`${pct(c.pctOfBookings)} of bookings`} />
            <Kpi label="Outstanding" value={sar(c.outstanding)} tone="amber" sub="Overdue installments" />
            <Kpi label="Collection Rate" value={pct(c.collectionRatePct, 0)} sub={`Of ${sar(c.dueToDate)} due to date`} />
            <Kpi label="90+ Days Overdue" value={sar(c.overdue90)} tone="red" />
          </div>
          <Card title="Outstanding Ageing (SAR)"><AgeingChart data={c.ageing} /></Card>
        </>
      )}

      {tab === "Construction" && (
        <Card   title={<span style={{ fontSize: "1rem" }}>Delivery Health</span>}
>
          {construction.map((p) => (
            <div key={p.project_id} className="health-row">
              <strong>{p.project_name}</strong>
              <ProgressBar value={p.actual_progress_pct} status={p.health_status} />
              <StatusPill status={p.health_status} />
            </div>
          ))}
        </Card>
      )}

      {tab === "Possession" && (
        <Card title="Upcoming Possessions">
          {possessions.upcoming.map((p) => (
            <div key={p.id} className="poss-row">
              <span>
                <strong>{p.name}</strong>
                <div style={{ color: "#8b95a8", fontSize: 12 }}>{p.city} · {p.pending} units pending handover</div>
              </span>
              <strong>{monthYear(p.next)}</strong>
            </div>
          ))}
          {possessions.handedOver.map((p) => (
            <div key={p.id} className="poss-row">
              <span>
                <strong>{p.name}</strong>
                <div style={{ color: "#8b95a8", fontSize: 12 }}>{p.city} · {p.handed} units handed over</div>
              </span>
              <span><span className="pill ok">Handed over</span> {p.handedOn && monthYear(p.handedOn)}</span>
            </div>
          ))}
        </Card>
      )}

      {tab === "Customer Service" && (
        <>
        {tickets?.data && (
          <div className="grid g4">
            <Kpi label="Tickets" value={tkTotal} tone="blue" sub={<SampleBadge rows={tk} />} />
            <Kpi label="Open Tickets" value={tkOpen} tone={tkOpen ? "amber" : "green"} />
            <Kpi label="Avg CSAT" value={csat == null ? "—" : `${csat.toFixed(1)} / 5`} tone="green" sub="Closed tickets only" />
            <Kpi label="Handover Snags Open" value={snags.reduce((s, x) => s + (x.openSnags || 0), 0)} sub="From con_hse_quality" />
          </div>
        )}
        <Card title="Customer Service Overview">
          {snags.map((s) => (
            <div key={s.id} className="poss-row">
              <span>
                <strong>{s.name}</strong>
                <div style={{ color: "#8b95a8", fontSize: 12 }}>{s.city}</div>
              </span>
              <span style={{ display: "flex", gap: 18, alignItems: "center", fontSize: 12, color: "#8b95a8" }}>
                <span><strong style={{ color: "#4f8cff" }}>{s.handoverSnags ?? "—"}</strong> handover snags</span>
                <span><strong style={{ color: "#4f8cff" }}>{s.openSnags ?? "—"}</strong> open</span>
                <span>{s.avgDaysOpen == null ? "— days open" : `${s.avgDaysOpen} days open`}</span>
                {ticketBy.has(s.id) ? (
                  <>
                    <span><strong style={{ color: "#4f8cff" }}>{ticketBy.get(s.id)!.tickets_total}</strong> tickets</span>
                    <span><strong style={{ color: "#4f8cff" }}>{ticketBy.get(s.id)!.open_tickets}</strong> open</span>
                    <span>CSAT {ticketBy.get(s.id)!.avg_csat ?? "n/a"}</span>
                  </>
                ) : (
                  <span>CSAT n/a</span>
                )}
                <StatusPill status={s.health} />
              </span>
            </div>
          ))}
          <div style={{ color: "#8b95a8", fontSize: 12, marginTop: 12 }}>
            {tickets?.data
              ? "Tickets and CSAT are sample data until a ticketing system feeds the lakehouse. "
              : "Ticket counts and CSAT scores are not in the lakehouse yet. "}
            Snags come from con_hse_quality. Status is the construction health of the linked project.
          </div>
        </Card>
        </>
      )}
    </>
  );
}
