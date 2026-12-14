-- Portfolio roll-up views, built on gold.con_project_scorecard.
-- NOT YET RUN. Review, then run each statement in the Athena console (one at a time,
-- in this order) with data source "s3tablescatalog/re-lakehouse-ot" and database "gold" selected.
--
-- Names are client-neutral (no currency suffix). The only place that knows the scorecard's
-- current column names is the "base" step of con_project_risk, so renaming later touches one spot.
-- Thresholds live in the "cfg" step. Edit them per client.

-- 1) Project level: normalised amounts, cost overrun %, RAG flags, ranks -----------------------
CREATE OR REPLACE VIEW con_project_risk AS
WITH cfg AS (
  SELECT 5.0 AS cost_red_pct, 0.0 AS cost_amber_pct,
         -20.0 AS sched_red_pts, -10.0 AS sched_amber_pts
),
base AS (
  SELECT
    project_id, project_name, project_type, city, status, health_status, delay_days,
    'SAR' AS currency_code,
    CAST(contract_value_sar AS DOUBLE) AS contract_value,
    CAST(budget_sar         AS DOUBLE) AS budget,
    CAST(planned_value_sar  AS DOUBLE) AS planned_value,
    CAST(earned_value_sar   AS DOUBLE) AS earned_value,
    CAST(actual_cost_sar    AS DOUBLE) AS actual_cost,
    CAST(planned_progress_pct AS DOUBLE) AS planned_progress_pct,
    CAST(actual_progress_pct  AS DOUBLE) AS actual_progress_pct,
    CAST(schedule_variance_pts AS DOUBLE) AS schedule_variance_pts
  FROM "s3tablescatalog/re-lakehouse-ot"."gold"."con_project_scorecard"
),
calc AS (
  SELECT b.*,
    ROUND(100.0 * (actual_cost - earned_value) / NULLIF(earned_value, 0), 2) AS cost_overrun_pct
  FROM base b
)
SELECT
  c.*,
  CASE WHEN cost_overrun_pct > cfg.cost_red_pct   THEN 'Red'
       WHEN cost_overrun_pct > cfg.cost_amber_pct THEN 'Amber'
       ELSE 'Green' END AS cost_flag,
  CASE WHEN schedule_variance_pts <= cfg.sched_red_pts   THEN 'Red'
       WHEN schedule_variance_pts <= cfg.sched_amber_pts THEN 'Amber'
       ELSE 'Green' END AS schedule_flag,
  RANK() OVER (ORDER BY actual_progress_pct DESC) AS progress_rank,
  RANK() OVER (ORDER BY delay_days DESC)          AS delay_rank
FROM calc c
CROSS JOIN cfg;

-- 2) One row: portfolio KPIs --------------------------------------------------------------------
CREATE OR REPLACE VIEW con_portfolio_kpis AS
SELECT
  MAX(currency_code)                                   AS currency_code,
  COUNT(*)                                             AS total_projects,
  COUNT_IF(status = 'In Progress')                     AS projects_in_progress,
  SUM(contract_value)                                  AS contract_value,
  SUM(budget)                                          AS budget,
  SUM(planned_value)                                   AS planned_value,
  SUM(earned_value)                                    AS earned_value,
  SUM(actual_cost)                                     AS actual_cost,
  ROUND(100.0 * SUM(actual_cost) / NULLIF(SUM(budget), 0), 2)                         AS budget_used_pct,
  ROUND(SUM(actual_progress_pct  * budget) / NULLIF(SUM(budget), 0), 2)               AS actual_progress_pct,
  ROUND(SUM(planned_progress_pct * budget) / NULLIF(SUM(budget), 0), 2)               AS planned_progress_pct,
  ROUND(SUM(earned_value) / NULLIF(SUM(actual_cost), 0), 3)                           AS cpi,
  ROUND(SUM(earned_value) / NULLIF(SUM(planned_value), 0), 3)                         AS spi,
  ROUND(100.0 * (SUM(actual_cost) - SUM(earned_value)) / NULLIF(SUM(earned_value), 0), 2) AS cost_overrun_pct,
  COUNT_IF(health_status = 'On Track')                 AS projects_on_track,
  COUNT_IF(health_status = 'At Risk')                  AS projects_at_risk_only,
  COUNT_IF(health_status = 'Delayed')                  AS projects_delayed,
  COUNT_IF(health_status <> 'On Track')                AS projects_at_risk,
  COUNT_IF(cost_flag = 'Red')                          AS projects_cost_red,
  COUNT_IF(schedule_flag = 'Red')                      AS projects_schedule_red
FROM con_project_risk;

-- 3) Concentration by city and by project type ---------------------------------------------------
CREATE OR REPLACE VIEW con_concentration AS
SELECT 'city' AS dimension, city AS name,
       COUNT(*) AS projects, SUM(contract_value) AS contract_value,
       ROUND(100.0 * SUM(contract_value) / SUM(SUM(contract_value)) OVER (), 2) AS share_pct
FROM con_project_risk
GROUP BY city
UNION ALL
SELECT 'project_type', project_type,
       COUNT(*), SUM(contract_value),
       ROUND(100.0 * SUM(contract_value) / SUM(SUM(contract_value)) OVER (), 2)
FROM con_project_risk
GROUP BY project_type;
