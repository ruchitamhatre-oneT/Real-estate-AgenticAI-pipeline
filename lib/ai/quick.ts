import "server-only";
import { getView } from "../athena";
import { pct, sar, sum } from "../format";
import { FOURD_PROJECTS } from "../fourd";
import { buildCollections } from "../postsales";
import { buildPreSales } from "../presales";
import type { Row } from "../types";

// Match whole questions only. Filters, comparisons and follow-ups belong to the model.
export async function quickAnswer(question: string, page: string) {
  const q = question.toLowerCase().trim().replace(/[?!.]+$/, "").replace(/\s+/g, " ");
  const active = page.split("/")[2];
  const result = (source: string, text: string, links: string[] = [], sample = false) =>
    ({ source, text, links, sample });
  const missing = (source: string) => result(source, "No data is available for this question. Check the dashboard feed.");
  const risk = q.match(/^why is (?:the )?(this project|p\d+) at (?:risk|riks)$/);
  const progress = q === "compare planned and actual progress for this project";
  const project = risk && risk[1] !== "this project" ? risk[1].toUpperCase() : active;
  const delays = /^(?:(?:what|which) projects are |(?:show|list)(?: me)?(?: the)? (?:projects (?:that are )?)?)(?:delayed|behind schedule)(?: projects)?$/.test(q);
  const costs = q === "compare project costs against budgets";

  if (delays || costs || ((risk || progress) && project)) {
    const source = "con_project_scorecard";
    const { data } = await getView(source);
    if (!data?.length) return missing(source);
    if (delays) {
      const byDays = (a: Row, b: Row) => (b.delay_days ?? 0) - (a.delay_days ?? 0);
      const delayed = data.filter(p => p.health_status === "Delayed").sort(byDays);
      const atRisk = data.filter(p => p.health_status === "At Risk" && p.delay_days > 0).sort(byDays);
      const lines = delayed.map(p => p.project_id + " · " + p.project_name +
        (p.delay_days != null ? " — " + p.delay_days + " days" : ""));
      const extra = atRisk.length ? "\n\nAt risk with recorded delays (" + atRisk.length + ")\n" +
        atRisk.map(p => p.project_id + " (" + p.delay_days + "d)").join(" · ") : "";
      return result(source, delayed.length + " of " + data.length + " projects are marked Delayed." +
        (lines.length ? "\n\n" + lines.join("\n") : "") + extra, delayed.map(p => p.project_id));
    }
    if (costs) {
      const ranked = data.filter(p => p.budget_sar > 0 && p.actual_cost_sar != null)
        .sort((a,b) => b.actual_cost_sar / b.budget_sar - a.actual_cost_sar / a.budget_sar);
      if (!ranked.length) return missing(source);
      const top = ranked.slice(0, 3);
      return result(source, sar(sum(ranked, "actual_cost_sar")) + " spent against " + sar(sum(ranked, "budget_sar")) +
        " budgeted across " + ranked.length + " projects.\n\nHighest budget use\n" +
        top.map(p => p.project_id + " · " + p.project_name + " — " + pct(100 * p.actual_cost_sar / p.budget_sar)).join("\n"),
        top.map(p => p.project_id));
    }
    const p = data.find(r => r.project_id === project);
    if (!p) return missing(source);
    const actual = p.actual_progress_pct, planned = p.planned_progress_pct;
    const lines = [p.project_id + " · " + p.project_name + " — " + (p.health_status ?? "Status unavailable")];
    if (actual != null && planned != null) {
      const gap = actual - planned;
      lines.push(pct(actual) + " complete vs " + pct(planned) + " planned. " +
        (gap ? Math.abs(gap).toFixed(2) + " percentage points " + (gap < 0 ? "behind" : "ahead of") + " plan." : "On plan."));
    }
    if (p.delay_days > 0) lines.push("Forecast delay of " + p.delay_days + " days.");
    if (p.spi != null && p.spi < 1) lines.push("SPI " + p.spi + " indicates slower progress than planned.");
    if (p.cpi != null && p.cpi < 1) lines.push("CPI " + p.cpi + " indicates costs exceed earned value.");
    if (risk) lines.push("These are risk indicators. The scorecard does not establish the underlying cause.");
    return result(source, lines.join("\n\n"));
  }
  if (q === "which tasks need attention" && active && Object.hasOwn(FOURD_PROJECTS, active)) {
    const source = "con_4d_task_status";
    const { data } = await getView(source, { construction: FOURD_PROJECTS[active].construction });
    if (!data?.length) return missing(source);
    const flagged = data.filter(t => t.needs_attention).sort((a,b) => b.days_overdue - a.days_overdue);
    return result(source, flagged.length + " of " + data.length + " tasks need attention.\n\n" +
      flagged.map(t => t.task_name + " — " + String(t.status).replaceAll("_", " ") +
        (t.days_overdue > 0 ? " · " + t.days_overdue + " days overdue" : "")).join("\n"));
  }
  if (/^what is (our|the) collection rate$/.test(q) || q === "how much is outstanding by ageing bucket") {
    const source = "re_installments";
    const { data } = await getView(source);
    if (!data?.length) return missing(source);
    const c = buildCollections(data, 0);
    return result(source, (c.dueToDate ? pct(c.collectionRatePct, 0) + " collection rate" : "No amount due to date") +
      "\n" + sar(c.collected) + " collected · " + sar(c.dueToDate) + " due to date\n\n" +
      sar(c.outstanding) + " outstanding\n" + c.ageing.map(b => b.label + " · " + sar(b.value)).join("\n"));
  }
  if (q === "summarize inventory and booking trends") {
    const source = "re_inventory_summary, re_sales_monthly";
    const [inventory, monthly] = await Promise.all([getView("re_inventory_summary"), getView("re_sales_monthly")]);
    if (!inventory.data?.length || !monthly.data?.length) return missing(source);
    const { kpis, trend } = buildPreSales({ inventory: inventory.data, monthly: monthly.data, funnel: [] });
    return result(source, kpis.unitsSold + " of " + kpis.totalUnits + " units sold · " + kpis.unitsAvailable +
      " available\n\nRecent bookings\n" + trend.slice(-3).map(m => m.month + " · " + sar(m.value)).join("\n"));
  }
  if (q === "summarize our latest cash position") {
    const source = "fin_cash_position_monthly";
    const { data } = await getView(source);
    if (!data?.length) return missing(source);
    const r = data.reduce((a,b) => a.month > b.month ? a : b);
    return result(source, "Sample data · " + String(r.month).slice(0,7) + "\n\nClosing cash · " + sar(r.closing_cash_sar) +
      "\nMinimum required · " + sar(r.minimum_cash_required_sar) + "\nHeadroom · " + sar(r.headroom_sar), [], true);
  }
  return null;
}
