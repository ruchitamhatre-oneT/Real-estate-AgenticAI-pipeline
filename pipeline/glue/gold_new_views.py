# New gold materialized views, in the same style as Gold-table.py.
# Run these cells ONCE in your Glue notebook (same session setup as Gold-table.ipynb), one at a time.
# Afterwards add the view names to VIEWS in re-03-gold.py (list at the bottom of this file).
# NOT YET RUN. If Spark rejects a construct inside a materialized view, send me the exact error.
#
# Notes
#  * The 4D views assume one building ("construction1"): schedule.csv has no building column yet.
#  * Views over dummy feeds keep the data_origin column, so the dashboard can show a SAMPLE DATA badge.
#  * fin_valuation_kpi reads two existing gold views (view on view). If Spark does not allow that,
#    replace those two tables with the silver tables they are built from.

# ======================================================================== 4D BIM
spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_progress_kpi
AS
SELECT
  k.construction,
  k.`date`                                                           AS kpi_date,
  k.is_past,
  k.percent_complete                                                 AS actual_percent,
  k.planned_percent,
  k.schedule_variance_pct,
  k.tasks_total, k.tasks_completed, k.tasks_in_progress, k.tasks_delayed,
  k.tasks_stalled, k.tasks_late_start, k.tasks_not_started,
  k.planned_cost_total, k.planned_value, k.earned_value, k.actual_cost,
  k.spi, k.cpi,
  CAST(k.earned_value - k.planned_value AS DECIMAL(18,2))            AS schedule_variance_value,
  CAST(k.earned_value - k.actual_cost AS DECIMAL(18,2))              AS cost_variance
FROM s3t_catalog.silver.con_4d_kpi_daily k""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_task_status
AS
SELECT
  construction, construction_name, as_of, task_code, task_name, wbs, contractor,
  planned_start, planned_end, baseline_start, baseline_end, planned_duration_days, planned_cost,
  in_current_schedule, element_count,
  status, status_label, status_order, status_text,
  percent_complete, planned_percent, schedule_gap_pct,
  actual_start, actual_end, actual_cost, earned_value, cost_variance,
  days_finish_variance, days_overdue, days_stalled, days_late_start, days_to_start, days_left,
  last_report_date, last_remarks, needs_attention, viewer_url
FROM s3t_catalog.silver.con_4d_tasks
WHERE as_of = (SELECT MAX(as_of) FROM s3t_catalog.silver.con_4d_tasks)""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_task_status_daily
AS
SELECT
  construction, `date` AS status_date, is_past, task_code, task_name, contractor,
  status, status_label, status_order,
  percent_complete, planned_percent, schedule_gap_pct, actual_cost,
  days_overdue, days_stalled, viewer_url
FROM s3t_catalog.silver.con_4d_task_status_daily""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_level_progress
AS
SELECT
  construction,
  `date`                                                             AS snapshot_date,
  is_past, level, level_order,
  SUM(element_count)                                                 AS elements_total,
  SUM(CASE WHEN status = 'completed'   THEN element_count ELSE 0 END) AS completed,
  SUM(CASE WHEN status = 'in_progress' THEN element_count ELSE 0 END) AS in_progress,
  SUM(CASE WHEN status = 'delayed'     THEN element_count ELSE 0 END) AS delayed,
  SUM(CASE WHEN status = 'stalled'     THEN element_count ELSE 0 END) AS stalled,
  SUM(CASE WHEN status = 'late_start'  THEN element_count ELSE 0 END) AS late_start,
  SUM(CASE WHEN status = 'not_started' THEN element_count ELSE 0 END) AS not_started,
  SUM(CASE WHEN status = 'no_link'     THEN element_count ELSE 0 END) AS no_link,
  CAST(100.0 * SUM(CASE WHEN status = 'completed' THEN element_count ELSE 0 END)
       / NULLIF(SUM(element_count) - SUM(CASE WHEN status = 'no_link' THEN element_count ELSE 0 END), 0)
       AS DECIMAL(6,1))                                              AS completed_pct
FROM s3t_catalog.silver.con_4d_level_status
GROUP BY construction, `date`, is_past, level, level_order""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_progress_history
AS
SELECT
  construction, task_code, task_name, contractor, report_date, percent_complete,
  actual_start, actual_end, actual_cost, remarks, reported_by, report_source_file, source_version
FROM s3t_catalog.silver.con_4d_progress_reports""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.con_4d_element_status
AS
SELECT
  construction, as_of, global_id, ifc_class, element_type, name, level, level_order,
  task_codes, linked, status, status_label, percent_complete, viewer_url
FROM s3t_catalog.silver.con_4d_elements
WHERE as_of = (SELECT MAX(as_of) FROM s3t_catalog.silver.con_4d_elements)""").show()

# ======================================================================== FINANCE (dummy feeds)
spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.fin_cash_position_monthly
AS
SELECT
  month, opening_cash_sar, net_cash_flow_sar, debt_drawdown_sar, debt_repayment_sar, equity_injection_sar,
  closing_cash_sar, minimum_cash_required_sar,
  CAST(closing_cash_sar - minimum_cash_required_sar AS DECIMAL(18,2))                       AS headroom_sar,
  CAST(100 * (closing_cash_sar - minimum_cash_required_sar)
       / NULLIF(minimum_cash_required_sar, 0) AS DECIMAL(8,1))                              AS headroom_pct,
  debt_balance_sar,
  CAST(debt_balance_sar - closing_cash_sar AS DECIMAL(18,2))                                AS net_debt_sar,
  CAST(closing_cash_sar / NULLIF(avg_monthly_outflow_3m_sar, 0) AS DECIMAL(8,2))            AS cash_cover_months,
  data_origin
FROM s3t_catalog.silver.fin_cash_position""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.fin_debt_facilities
AS
SELECT
  facility_id, facility_name, lender, facility_type, limit_sar, drawn_sar,
  CAST(limit_sar - drawn_sar AS DECIMAL(18,2))                               AS undrawn_sar,
  CAST(100 * drawn_sar / NULLIF(limit_sar, 0) AS DECIMAL(6,1))               AS utilisation_pct,
  interest_rate_pct, maturity_date,
  CAST(months_between(maturity_date, as_of_date) AS INT)                     AS months_to_maturity,
  as_of_date, data_origin
FROM s3t_catalog.silver.fin_debt_facilities""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.fin_capex_monthly
AS
SELECT
  month, category, budget_sar, actual_sar,
  CAST(actual_sar - budget_sar AS DECIMAL(18,2))                             AS variance_sar,
  CAST(100 * (actual_sar - budget_sar) / NULLIF(budget_sar, 0) AS DECIMAL(7,1)) AS variance_pct,
  data_origin
FROM s3t_catalog.silver.fin_capex_monthly""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.fin_valuation_kpi
AS
SELECT
  v.month,
  l.ltm_ebitda_sar,
  v.ev_ebitda_multiple,
  CAST(l.ltm_ebitda_sar * v.ev_ebitda_multiple AS DECIMAL(18,2))             AS enterprise_value_sar,
  c.debt_balance_sar,
  c.closing_cash_sar,
  CAST(c.debt_balance_sar - c.closing_cash_sar AS DECIMAL(18,2))             AS net_debt_sar,
  CAST(l.ltm_ebitda_sar * v.ev_ebitda_multiple - (c.debt_balance_sar - c.closing_cash_sar)
       AS DECIMAL(18,2))                                                     AS equity_value_sar,
  CAST((c.debt_balance_sar - c.closing_cash_sar) / NULLIF(l.ltm_ebitda_sar, 0) AS DECIMAL(6,2)) AS net_debt_to_ebitda,
  v.wacc_pct,
  i.invested_capital_sar,
  CAST(100 * i.nopat_sar / NULLIF(i.invested_capital_sar, 0) AS DECIMAL(6,2)) AS roic_pct,
  CAST(i.nopat_sar - v.wacc_pct / 100 * i.invested_capital_sar AS DECIMAL(18,2)) AS economic_profit_sar,
  v.data_origin
FROM s3t_catalog.silver.fin_valuation_inputs v
JOIN (
  SELECT month,
         SUM(ebitda_sar) OVER (ORDER BY month ROWS BETWEEN 11 PRECEDING AND CURRENT ROW) AS ltm_ebitda_sar,
         COUNT(*)        OVER (ORDER BY month ROWS BETWEEN 11 PRECEDING AND CURRENT ROW) AS months_in_window
  FROM s3t_catalog.gold.fin_company_pnl_monthly
) l ON l.month = v.month AND l.months_in_window = 12
LEFT JOIN s3t_catalog.silver.fin_cash_position c ON c.month = v.month
LEFT JOIN (
  SELECT as_of_month, SUM(invested_capital_sar) AS invested_capital_sar, SUM(nopat_proxy_sar) AS nopat_sar
  FROM s3t_catalog.gold.fin_capital_value_kpi
  GROUP BY as_of_month
) i ON i.as_of_month = v.month""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.fin_acquisitions
AS
SELECT
  acquisition_id, name, acquisition_type, city, closed_date, status, price_sar,
  irr_at_close_pct, current_irr_pct,
  CAST(current_irr_pct - irr_at_close_pct AS DECIMAL(6,2))                   AS irr_variance_pts,
  CASE WHEN current_irr_pct > irr_at_close_pct THEN 'Ahead of plan'
       WHEN current_irr_pct < irr_at_close_pct THEN 'Behind plan'
       ELSE 'On plan' END                                                    AS performance,
  revenue_fy_sar, ebitda_fy_sar, data_origin
FROM s3t_catalog.silver.fin_acquisitions""").show()

# ======================================================================== CORPORATE (dummy feeds)
spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.corp_fy_targets
AS
SELECT
  fy, kpi_code, kpi_name, category, unit, fy_target, ytd_actual, fy_outlook, fy_plus2_target,
  CAST(100 * fy_outlook / NULLIF(fy_target, 0) AS DECIMAL(6,1))              AS outlook_vs_target_pct,
  CASE WHEN fy_outlook / NULLIF(fy_target, 0) >= 0.99 THEN 'On Track'
       WHEN fy_outlook / NULLIF(fy_target, 0) >= 0.90 THEN 'At Risk'
       ELSE 'Off Track' END                                                  AS status,
  as_of_date, data_origin
FROM s3t_catalog.silver.corp_fy_targets""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.corp_strategic_initiatives
AS
SELECT
  initiative_id, initiative_name, category, owner, start_date, end_date,
  percent_done, time_elapsed_pct,
  CAST(percent_done - time_elapsed_pct AS DECIMAL(6,2))                      AS schedule_gap_pts,
  budget_sar, spent_sar,
  CAST(100 * spent_sar / NULLIF(budget_sar, 0) AS DECIMAL(6,1))              AS budget_used_pct,
  status, as_of_date, data_origin
FROM s3t_catalog.silver.corp_strategic_initiatives""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.corp_market_expansion
AS
SELECT city, expansion_status, priority, projects, existing_budget_sar, first_launch_date,
       planned_gdv_sar, capex_committed_sar, data_origin
FROM s3t_catalog.silver.corp_market_expansion""").show()

spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.risk_indicator_definitions
AS
SELECT indicator_id, indicator_name, category, unit, direction, amber_threshold, red_threshold,
       formula_note, source_available, data_origin
FROM s3t_catalog.silver.corp_risk_indicators""").show()

# ======================================================================== CUSTOMER SERVICE (dummy tickets, real ids)
spark.sql("""CREATE MATERIALIZED VIEW IF NOT EXISTS s3t_catalog.gold.re_customer_service_summary
AS
SELECT
  t.re_project_id,
  p.project_name,
  COUNT(*)                                                                   AS tickets_total,
  SUM(CASE WHEN t.status = 'Open' THEN 1 ELSE 0 END)                         AS open_tickets,
  CAST(AVG(t.csat_score) AS DECIMAL(4,2))                                    AS avg_csat,
  CAST(AVG(t.resolution_days) AS DECIMAL(6,1))                               AS avg_resolution_days,
  MAX(t.opened_date)                                                         AS last_ticket_date,
  MAX(t.data_origin)                                                         AS data_origin
FROM s3t_catalog.silver.re_service_tickets t
LEFT JOIN (SELECT DISTINCT re_project_id, project_name FROM s3t_catalog.silver.re_projects) p
       ON p.re_project_id = t.re_project_id
GROUP BY t.re_project_id, p.project_name""").show()

# ======================================================================== add these to VIEWS in re-03-gold.py
NEW_GOLD_VIEWS = [
    "con_4d_progress_kpi", "con_4d_task_status", "con_4d_task_status_daily", "con_4d_level_progress", "con_4d_element_status",
    "con_4d_progress_history",
    "fin_cash_position_monthly", "fin_debt_facilities", "fin_capex_monthly", "fin_valuation_kpi", "fin_acquisitions",
    "corp_fy_targets", "corp_strategic_initiatives", "corp_market_expansion", "risk_indicator_definitions",
    "re_customer_service_summary",
]
