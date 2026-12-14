"use client";

import { useState } from "react";
import { byId, costOverrunPct, groupSum, pct, sar, signed, sum } from "@/lib/format";
import { Card, Kpi, StatusPill } from "@/components/ui";
import Tabs from "@/components/Tabs";
import { BudgetVsCost, HBar } from "@/components/charts";
import type { Feed, Row } from "@/lib/types";
import { CapitalTab, CashTab, StrategyTab } from "./ExecutiveExtra";

const TABS = ["Portfolio Performance", "Risks & Early Warnings", "Cash & Liquidity", "Strategy & Growth", "Capital Allocation"] as const;
type Tab = (typeof TABS)[number];

export type ExecutiveFeeds = Record<"cash" | "debt" | "targets" | "initiatives" | "expansion" | "valuation" | "capex" | "acquisitions", Feed>;
export default function ExecutiveView({ rows, feeds }: { rows: Row[]; feeds: ExecutiveFeeds }) {
  const [tab, setTab] = useState<Tab>(TABS[0]);
  return (
    <>
      <h1>Executive</h1>
      <Tabs tabs={TABS} active={tab} onChange={setTab} />
      {tab === TABS[0] && <Performance rows={rows} />}
      {tab === TABS[1] && <Risks rows={rows} />}
      {tab === TABS[2] && <CashTab cash={feeds.cash} debt={feeds.debt} />}
      {tab === TABS[3] && <StrategyTab targets={feeds.targets} initiatives={feeds.initiatives} expansion={feeds.expansion} />}
      {tab === TABS[4] && <CapitalTab valuation={feeds.valuation} capex={feeds.capex} acquisitions={feeds.acquisitions} />}
    </>
  );
}

function Performance({ rows }: { rows: Row[] }) {
  const budget = sum(rows, "budget_sar");
  const cost = sum(rows, "actual_cost_sar");
  const ev = sum(rows, "earned_value_sar");
  const pv = sum(rows, "planned_value_sar");
  const cpi = cost ? ev / cost : 0;
  const spi = pv ? ev / pv : 0;
  const sorted = [...rows].sort((a, b) => b.contract_value_sar - a.contract_value_sar);

  return (
    <>
      <div className="grid g6">
        <Kpi label="Contract Value" value={sar(sum(rows, "contract_value_sar"))} tone="blue" />
        <Kpi label="Budget" value={sar(budget)} />
        <Kpi label="Actual Cost" value={sar(cost)} tone="amber" sub={`${pct((cost / budget) * 100)} of budget`} />
        <Kpi label="Earned Value" value={sar(ev)} tone="green" />
        <Kpi label="Portfolio CPI" value={cpi.toFixed(2)} tone={cpi >= 1 ? "green" : "red"} sub="Earned value / actual cost" />
        <Kpi label="Portfolio SPI" value={spi.toFixed(2)} tone={spi >= 1 ? "green" : "red"} sub="Earned value / planned value" />
      </div>
      <div className="grid g2">
        <Card title="Budget vs Actual Cost by Project"><BudgetVsCost rows={rows} /></Card>
        <Card title="Contract Value by Project Type"><HBar data={groupSum(rows, "project_type", "contract_value_sar")} /></Card>
      </div>
      <Card title="Financial Performance by Project">
        <table>
          <thead>
            <tr><th>ID</th><th>Project</th><th>Type</th><th>Contract value</th><th>Budget</th><th>Actual cost</th><th>Budget used</th><th>CPI</th><th>SPI</th><th>Status</th></tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <tr key={p.project_id}>
                <td>{p.project_id}</td><td><strong>{p.project_name}</strong></td><td>{p.project_type}</td>
                <td>{sar(p.contract_value_sar)}</td><td>{sar(p.budget_sar)}</td><td>{sar(p.actual_cost_sar)}</td>
                <td>{pct(p.budget_used_pct)}</td>
                <td className={p.cpi >= 1 ? "green" : "red"}>{p.cpi}</td>
                <td className={p.spi >= 1 ? "green" : "red"}>{p.spi}</td>
                <td><StatusPill status={p.health_status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

const costTone = (v: number) => (v > 5 ? "red" : v > 0 ? "amber" : "green");
const schedTone = (v: number) => (v <= -20 ? "red" : v <= -10 ? "amber" : "green");

function Risks({ rows }: { rows: Row[] }) {
  const delayed = rows.filter((r) => r.health_status === "Delayed").length;
  const atRisk = rows.filter((r) => r.health_status === "At Risk").length;
  const overrun = rows.filter((r) => costOverrunPct(r) > 5).length;
  const totalContract = sum(rows, "contract_value_sar");
  const topCity = groupSum(rows, "city", "contract_value_sar")[0];
  const sorted = [...rows].sort(byId);

  return (
    <>
      <div className="grid g4">
        <Kpi label="Delayed Projects" value={delayed} tone="red" sub={`of ${rows.length}`} />
        <Kpi label="At Risk Projects" value={atRisk} tone="amber" sub="Watch list" />
        <Kpi label="Cost Overrun > 5%" value={overrun} tone="red" sub="Actual cost vs earned value" />
        <Kpi
          label="Largest City Share"
          value={pct((topCity.value / totalContract) * 100)}
          sub={`${topCity.name}, by contract value`}
          tone="amber"
        />
      </div>

      <Card title="Project Risk Heatmap (cost, schedule)">
        <table>
          <thead>
            <tr><th>ID</th><th>Project</th><th>City</th><th>Cost overrun (AC vs EV)</th><th>Schedule variance</th><th>Delay (days)</th><th>Health</th></tr>
          </thead>
          <tbody>
            {sorted.map((p) => {
              const c = costOverrunPct(p);
              return (
                <tr key={p.project_id}>
                  <td>{p.project_id}</td><td><strong>{p.project_name}</strong></td><td>{p.city}</td>
                  <td className={costTone(c)}><strong>{signed(c)}</strong></td>
                  <td className={schedTone(p.schedule_variance_pts)}><strong>{signed(p.schedule_variance_pts, 1, " pts")}</strong></td>
                  <td className={p.delay_days > 0 ? "red" : ""}>{p.delay_days}</td>
                  <td><StatusPill status={p.health_status} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div style={{ color: "#8b95a8", fontSize: 12, marginTop: 10 }}>
          Cost: red above +5%, amber above 0%. Schedule: red at -20 pts or worse, amber -10 to -20.
        </div>
      </Card>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card title="Contract Value Concentration by City"><HBar data={groupSum(rows, "city", "contract_value_sar")} /></Card>
        <Card title="Contract Value Concentration by Type"><HBar data={groupSum(rows, "project_type", "contract_value_sar")} color="#22c3a6" /></Card>
      </div>
    </>
  );
}
