import { getView } from "@/lib/athena";
import { ErrorBox } from "@/components/ui";
import ExecutiveView from "./ExecutiveView";

export const dynamic = "force-dynamic";

export default async function Executive() {
  const [sc, cash, debt, targets, initiatives, expansion, valuation, capex, acquisitions] = await Promise.all([
    getView("con_project_scorecard"),
    getView("fin_cash_position_monthly"),
    getView("fin_debt_facilities"),
    getView("corp_fy_targets"),
    getView("corp_strategic_initiatives"),
    getView("corp_market_expansion"),
    getView("fin_valuation_kpi"),
    getView("fin_capex_monthly"),
    getView("fin_acquisitions"),
  ]);
  if (sc.error || !sc.data) return <><h1>Executive</h1><ErrorBox message={sc.error} /></>;

  // These come from the new pipeline feeds. A missing view only affects its own tab.
  const feeds = { cash, debt, targets, initiatives, expansion, valuation, capex, acquisitions };
  return <ExecutiveView rows={sc.data} feeds={feeds} />;
}
