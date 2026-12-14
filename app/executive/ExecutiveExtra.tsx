"use client";

import { pct, sar, sum } from "@/lib/format";
import { Card, Kpi, Pending, ProgressBar, SampleBadge, StatusPill } from "@/components/ui";
import { CapexChart, CashTrend } from "@/components/charts";
import type { Feed, Row } from "@/lib/types";

const byMonth = (a: Row, b: Row) => String(a.month).localeCompare(String(b.month));
const num = (v: number | null | undefined, d = 1) => (v == null ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d }));
const kpiVal = (v: number | null | undefined, unit: string) => (v == null ? "—" : unit === "SAR" ? sar(v) : unit === "count" ? num(v, 0) : num(v, 2));
const day = (d: unknown) => (d ? String(d).slice(0, 10) : "—");

/** Cash position, headroom and debt facilities. */
export function CashTab({ cash, debt }: { cash: Feed; debt: Feed }) {
  if (!cash.data) return <Pending title="Cash & Liquidity" feed={cash} />;
  const rows = [...cash.data].sort(byMonth);
  const last = rows[rows.length - 1];
  if (!last) return <Pending title="Cash & Liquidity" feed={{ error: "No rows in fin_cash_position_monthly." }} />;
  const trend = rows.slice(-24);

  return (
    <>
      <div className="grid g4">
        <Kpi label="Closing Cash" value={sar(last.closing_cash_sar)} tone="blue" sub={`${String(last.month).slice(0, 7)} · minimum ${sar(last.minimum_cash_required_sar)}`} />
        <Kpi
          label="Headroom Over Minimum"
          value={sar(last.headroom_sar)}
          tone={last.headroom_sar >= 0 ? "green" : "red"}
          sub={`${pct(last.headroom_pct)} above the required level`}
        />
        <Kpi label="Net Debt" value={sar(last.net_debt_sar)} tone="amber" sub={`Gross debt ${sar(last.debt_balance_sar)}`} />
        <Kpi label="Cash Cover" value={last.cash_cover_months == null ? "—" : `${num(last.cash_cover_months)} months`} sub="Closing cash / avg monthly outflow (3m)" />
      </div>

      <Card title="Closing Cash vs Minimum Requirement" right={<SampleBadge rows={rows} />}>
        <CashTrend data={trend} />
      </Card>

      <div style={{ height: 14 }} />
      {!debt.data ? (
        <Pending title="Debt Facilities" feed={debt} />
      ) : (
        <Card title="Debt Facilities" right={<SampleBadge rows={debt.data} />}>
          <table>
            <thead>
              <tr><th>Facility</th><th>Lender</th><th>Type</th><th>Limit</th><th>Drawn</th><th>Utilisation</th><th>Rate</th><th>Maturity</th><th>Months left</th></tr>
            </thead>
            <tbody>
              {[...debt.data].sort((a, b) => String(a.maturity_date).localeCompare(String(b.maturity_date))).map((f) => (
                <tr key={f.facility_id}>
                  <td><strong>{f.facility_name}</strong></td>
                  <td>{f.lender}</td>
                  <td>{f.facility_type}</td>
                  <td>{sar(f.limit_sar)}</td>
                  <td>{sar(f.drawn_sar)}</td>
                  <td style={{ minWidth: 140 }}><ProgressBar value={f.utilisation_pct} /></td>
                  <td>{pct(f.interest_rate_pct, 2)}</td>
                  <td>{day(f.maturity_date)}</td>
                  <td className={f.months_to_maturity != null && f.months_to_maturity <= 12 ? "amber" : ""}>{f.months_to_maturity ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

/** FY targets, strategic initiatives and market expansion. */
export function StrategyTab({ targets, initiatives, expansion }: { targets: Feed; initiatives: Feed; expansion: Feed }) {
  return (
    <>
      <Targets feed={targets} />
      <div style={{ height: 14 }} />
      <Initiatives feed={initiatives} />
      <div style={{ height: 14 }} />
      <Expansion feed={expansion} />
    </>
  );
}

function Targets({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="FY Targets" feed={feed} />;
  const fy = Math.max(...data.map((r) => r.fy));
  const rows = data.filter((r) => r.fy === fy);
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <>
      <div className="grid g4">
        <Kpi label={`FY${fy} KPIs Tracked`} value={rows.length} tone="blue" />
        <Kpi label="On Track" value={count("On Track")} tone="green" />
        <Kpi label="At Risk" value={count("At Risk")} tone="amber" />
        <Kpi label="Off Track" value={count("Off Track")} tone="red" />
      </div>
      <Card title={`FY${fy} Targets vs Outlook`} right={<SampleBadge rows={rows} />}>
        <table>
          <thead>
            <tr><th>KPI</th><th>Category</th><th>Unit</th><th>FY target</th><th>YTD actual</th><th>FY outlook</th><th>Outlook vs target</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kpi_code}>
                <td><strong>{r.kpi_name}</strong></td>
                <td>{r.category}</td>
                <td>{r.unit}</td>
                <td>{kpiVal(r.fy_target, r.unit)}</td>
                <td>{kpiVal(r.ytd_actual, r.unit)}</td>
                <td>{kpiVal(r.fy_outlook, r.unit)}</td>
                <td>{pct(r.outlook_vs_target_pct)}</td>
                <td><StatusPill status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function Initiatives({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="Strategic Initiatives" feed={feed} />;
  return (
    <Card title="Strategic Initiatives" right={<SampleBadge rows={data} />}>
      <table>
        <thead>
          <tr><th>Initiative</th><th>Owner</th><th>Done</th><th>Time elapsed</th><th>Gap</th><th>Budget used</th><th>Status</th></tr>
        </thead>
        <tbody>
          {data.map((i) => (
            <tr key={i.initiative_id}>
              <td><strong>{i.initiative_name}</strong><div style={{ color: "#8b95a8", fontSize: 12 }}>{i.category}</div></td>
              <td>{i.owner}</td>
              <td style={{ minWidth: 150 }}><ProgressBar value={i.percent_done} /></td>
              <td>{pct(i.time_elapsed_pct, 0)}</td>
              <td className={i.schedule_gap_pts < -10 ? "red" : i.schedule_gap_pts < 0 ? "amber" : "green"}>
                {i.schedule_gap_pts > 0 ? "+" : ""}{num(i.schedule_gap_pts)} pts
              </td>
              <td>{pct(i.budget_used_pct, 0)}</td>
              <td>{i.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Expansion({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="Market Expansion" feed={feed} />;
  return (
    <Card title="Market Expansion" right={<SampleBadge rows={data} />}>
      <table>
        <thead>
          <tr><th>City</th><th>Status</th><th>Priority</th><th>Projects</th><th>First launch</th><th>Planned GDV</th><th>Capex committed</th></tr>
        </thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.city}>
              <td><strong>{c.city}</strong></td>
              <td>{c.expansion_status}</td>
              <td>{c.priority}</td>
              <td>{c.projects}</td>
              <td>{day(c.first_launch_date)}</td>
              <td>{sar(c.planned_gdv_sar)}</td>
              <td>{sar(c.capex_committed_sar)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Valuation, capex against budget and acquisitions. */
export function CapitalTab({ valuation, capex, acquisitions }: { valuation: Feed; capex: Feed; acquisitions: Feed }) {
  return (
    <>
      <Valuation feed={valuation} />
      <div style={{ height: 14 }} />
      <Capex feed={capex} />
      <div style={{ height: 14 }} />
      <Acquisitions feed={acquisitions} />
    </>
  );
}

function Valuation({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="Valuation" feed={feed} />;
  const rows = [...data].sort(byMonth);
  const v = rows[rows.length - 1];
  if (!v) return <Pending title="Valuation" feed={{ error: "No rows in fin_valuation_kpi." }} />;
  const spread = v.roic_pct == null || v.wacc_pct == null ? null : v.roic_pct - v.wacc_pct;
  return (
    <>
      <div className="grid g4">
        <Kpi label="Enterprise Value" value={sar(v.enterprise_value_sar)} tone="blue" sub={`${num(v.ev_ebitda_multiple, 1)}x LTM EBITDA of ${sar(v.ltm_ebitda_sar)}`} />
        <Kpi label="Equity Value" value={sar(v.equity_value_sar)} tone="green" sub={`Net debt ${sar(v.net_debt_sar)}`} />
        <Kpi label="Net Debt / EBITDA" value={v.net_debt_to_ebitda == null ? "—" : `${num(v.net_debt_to_ebitda, 2)}x`} tone={v.net_debt_to_ebitda > 3 ? "red" : "green"} />
        <Kpi
          label="ROIC vs WACC"
          value={`${pct(v.roic_pct)} / ${pct(v.wacc_pct)}`}
          tone={spread == null ? "" : spread >= 0 ? "green" : "red"}
          sub={`Economic profit ${sar(v.economic_profit_sar)} · ${String(v.month).slice(0, 7)}`}
        />
      </div>
      <div style={{ textAlign: "right", marginBottom: 8 }}><SampleBadge rows={rows} /></div>
    </>
  );
}

function Capex({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="Capex" feed={feed} />;
  const months = new Map<string, { month: string; budget: number; actual: number }>();
  data.forEach((r) => {
    const m = months.get(r.month) || { month: r.month, budget: 0, actual: 0 };
    m.budget += r.budget_sar || 0;
    m.actual += r.actual_sar || 0;
    months.set(r.month, m);
  });
  const series = [...months.values()].sort(byMonth).slice(-18);
  const latest = series[series.length - 1]?.month;
  const cats = data.filter((r) => r.month === latest);
  const budget = sum(data, "budget_sar");
  const actual = sum(data, "actual_sar");
  return (
    <div className="grid g2">
      <Card title="Capex: Budget vs Actual (SAR)" right={<SampleBadge rows={data} />}>
        <CapexChart data={series} />
        <div style={{ color: "#8b95a8", fontSize: 12 }}>
          All months: budget {sar(budget)}, actual {sar(actual)} ({budget ? pct((actual / budget) * 100) : "—"} of budget).
        </div>
      </Card>
      <Card title={`By Category, ${String(latest).slice(0, 7)}`}>
        <table>
          <thead><tr><th>Category</th><th>Budget</th><th>Actual</th><th>Variance</th></tr></thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.category}>
                <td>{c.category}</td>
                <td>{sar(c.budget_sar)}</td>
                <td>{sar(c.actual_sar)}</td>
                <td className={c.variance_sar > 0 ? "red" : "green"}>{c.variance_pct > 0 ? "+" : ""}{num(c.variance_pct)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function Acquisitions({ feed }: { feed: Feed }) {
  const data = feed.data;
  if (!data) return <Pending title="Acquisitions" feed={feed} />;
  return (
    <Card title="Acquisitions" right={<SampleBadge rows={data} />}>
      <table>
        <thead>
          <tr><th>Name</th><th>Type</th><th>City</th><th>Closed</th><th>Price</th><th>IRR at close</th><th>Current IRR</th><th>Revenue (FY)</th><th>EBITDA (FY)</th><th>Performance</th></tr>
        </thead>
        <tbody>
          {data.map((a) => (
            <tr key={a.acquisition_id}>
              <td><strong>{a.name}</strong></td>
              <td>{a.acquisition_type}</td>
              <td>{a.city}</td>
              <td>{day(a.closed_date)}</td>
              <td>{sar(a.price_sar)}</td>
              <td>{pct(a.irr_at_close_pct)}</td>
              <td>{pct(a.current_irr_pct)}</td>
              <td>{sar(a.revenue_fy_sar)}</td>
              <td>{sar(a.ebitda_fy_sar)}</td>
              <td><StatusPill status={a.performance} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
