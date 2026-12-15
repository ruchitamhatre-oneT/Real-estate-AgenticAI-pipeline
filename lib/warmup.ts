import "server-only";
import { getView, type ViewName } from "./athena";
import { getModel } from "./bim4d";
import { FOURD_PROJECTS } from "./fourd";
import { errorMessage, log } from "./log";

// Views read by the dashboard pages without a filter.
const PAGE_VIEWS: ViewName[] = [
  "con_project_scorecard",
  "con_hse_quality",
  "re_inventory_summary",
  "re_sales_funnel",
  "re_sales_monthly",
  "re_installments",
  "re_collections_monthly",
  "re_possessions",
  "re_customer_service_summary",
  "fin_cash_position_monthly",
  "fin_debt_facilities",
  "fin_capex_monthly",
  "fin_valuation_kpi",
  "fin_acquisitions",
  "corp_fy_targets",
  "corp_strategic_initiatives",
  "corp_market_expansion",
];

/** Loads every page's data, and the 4D model of each project, into the server cache. Never throws. */
export async function warmCache(): Promise<void> {
  const started = Date.now();
  try {
    const constructions = Object.values(FOURD_PROJECTS).map((p) => p.construction);
    await Promise.all([
      ...PAGE_VIEWS.map((v) => getView(v)),
      ...constructions.flatMap((c) => [
        getView("con_4d_progress_kpi", { construction: c }),
        getView("con_4d_task_status", { construction: c }),
        getView("con_4d_level_progress", { construction: c }),
        getModel(c).catch((e) => log.warn("warmup.model_failed", { construction: c, message: errorMessage(e) })),
      ]),
    ]);
    log.info("warmup.done", { ms: Date.now() - started });
  } catch (e) {
    log.warn("warmup.failed", { message: errorMessage(e) });
  }
}
