import "server-only";
import { getView } from "../athena";
import { buildPreSales } from "../presales";
import { buildCollections } from "../postsales";
import { costOverrunPct, sum, weightedProgress } from "../format";
import { FOURD_PROJECTS } from "../fourd";
import type { Row } from "../types";

const pick = (row: Row, fields: string) => Object.fromEntries(fields.split(" ").map(k => [k, row[k] ?? null]));

export async function readMetric(name: string, project: string) {
  const source = (views: string, data: unknown, sample = false) => ({ views, data, sample });
  if (name === "sales") {
    const [inventory, funnel, monthly] = await Promise.all([
      getView("re_inventory_summary"), getView("re_sales_funnel"), getView("re_sales_monthly"),
    ]);
    if (!inventory.data?.length || !funnel.data?.length || !monthly.data?.length) return null;
    const { kpis, stages, trend } = buildPreSales({ inventory: inventory.data, funnel: funnel.data, monthly: monthly.data });
    return source("re_inventory_summary, re_sales_funnel, re_sales_monthly", { kpis, stages, trend: trend.slice(-12) });
  }
  if (name === "collections") {
    const [inst, inv] = await Promise.all([getView("re_installments"), getView("re_inventory_summary")]);
    if (!inst.data?.length || !inv.data?.length) return null;
    return source("re_installments, re_inventory_summary", buildCollections(inst.data, sum(inv.data, "sold_value_sar")));
  }
  if (name === "cash") {
    const { data } = await getView("fin_cash_position_monthly");
    if (!data?.length) return null;
    const latest = [...data].sort((a,b) => String(b.month).localeCompare(String(a.month)))[0];
    return source("fin_cash_position_monthly", pick(latest, "month closing_cash_sar minimum_cash_required_sar headroom_sar"), true);
  }
  if (name === "tasks") {
    if (!Object.hasOwn(FOURD_PROJECTS, project)) return null;
    const { data } = await getView("con_4d_task_status", { construction: FOURD_PROJECTS[project].construction });
    if (!data?.length) return null;
    return source("con_4d_task_status", { project, total: data.length, tasks: data.slice(0, 80).map(t =>
      pick(t, "as_of task_code task_name status planned_start planned_end percent_complete days_overdue needs_attention")) });
  }
  if (name !== "projects") return null;
  const { data } = await getView("con_project_scorecard");
  if (!data?.length) return null;
  const rows = project ? data.filter(p => p.project_id === project) : data;
  if (!rows.length) return null;
  return source("con_project_scorecard", {
    count: rows.length, budget_sar: sum(rows, "budget_sar"), actual_cost_sar: sum(rows, "actual_cost_sar"),
    progress_pct: weightedProgress(rows, "actual_progress_pct"),
    projects: rows.slice(0, 60).map(p => ({
      ...pick(p, "project_id project_name health_status planned_progress_pct actual_progress_pct schedule_variance_pts delay_days forecast_end_date budget_sar actual_cost_sar spi cpi"),
      cost_overrun_pct: p.earned_value_sar && p.actual_cost_sar != null ? costOverrunPct(p) : null,
    })),
  });
}
