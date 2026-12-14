# KPI definitions

Every KPI the dashboard shows today, its formula, and the gold table and columns it uses.
Column details are in `DATA_SCHEMA.md`. Formulas live in `lib/presales.ts`, `lib/postsales.ts`
and `lib/format.ts`, and in the pages under `app/`.

## Computed in the gold layer (read as-is)

| KPI | Table | Column |
|---|---|---|
| Progress, planned and actual | `con_project_scorecard` | `planned_progress_pct`, `actual_progress_pct` |
| Schedule variance | `con_project_scorecard` | `schedule_variance_pts` |
| SPI, CPI per project | `con_project_scorecard` | `spi`, `cpi` |
| Budget used, budget variance | `con_project_scorecard` | `budget_used_pct`, `budget_variance_sar` |
| Delay | `con_project_scorecard` | `delay_days`, `forecast_end_date` |
| Project health (On Track, At Risk, Delayed) | `con_project_scorecard` | `health_status` |
| Installment ageing bucket | `re_installments` | `ageing_bucket` (Paid, Not due, 1-30, 31-60, 61-90, 90+) |
| Installment outstanding | `re_installments` | `outstanding_sar`, `days_past_due` |

## Overview

| KPI | Formula | Source |
|---|---|---|
| Total Projects | Row count | `con_project_scorecard` |
| Bookings (Value) | Sum of `sold_value_sar` | `re_inventory_summary` |
| Collections | Sum of `collected_amount_sar` | `re_installments` |
| Collections, % of bookings | Collections / Bookings (Value) | `re_installments`, `re_inventory_summary` |
| Outstanding | Sum of `outstanding_sar` where `is_due` is true | `re_installments` |
| Construction Progress | Average of `actual_progress_pct` weighted by `budget_sar` | `con_project_scorecard` |
| Projects At Risk | Count where `health_status` is not On Track | `con_project_scorecard` |
| Booking vs Collection Trend | Cumulative bookings by month (bars). Line: cumulative collections / cumulative bookings. | `re_sales_monthly` (`booking_value_sar`), `re_collections_monthly` (`collected_sar`) |
| Upcoming Possessions | Per project, earliest `forecast_possession_date` among pending handovers | `re_possessions`, `re_inventory_summary` (names) |

## Pre-Sales

| KPI | Formula | Source |
|---|---|---|
| Sellable Projects | Distinct `re_project_id` | `re_inventory_summary` |
| Total Units | Sum of `total_units` | `re_inventory_summary` |
| Units Sold | Sum of `units_sold` | `re_inventory_summary` |
| GDV | Sum of `gdv_sar` | `re_inventory_summary` |
| Average Selling Price | Sum `sold_value_sar` / sum `units_sold` | `re_inventory_summary` |
| Absorption Rate | Units sold / total units | `re_inventory_summary` |
| Units Sold vs Unsold | Sold, available, blocked unit counts | `re_inventory_summary` |
| Sales Funnel | Sums of `leads`, `qualified`, `site_visit`, `negotiation`, `booked` | `re_sales_funnel` |
| Lead-to-booking conversion | `booked` / `leads` | `re_sales_funnel` |
| Booking Value Trend | Sum of `booking_value_sar` by `booking_month`, with running total | `re_sales_monthly` |
| Available Units by Development | Sum of `units_available` per project | `re_inventory_summary` |

## Post-Sales

| KPI | Formula | Source |
|---|---|---|
| Total Collections | Sum of `collected_amount_sar` | `re_installments` |
| Outstanding | Sum of `outstanding_sar` where `is_due` | `re_installments` |
| Collection Rate | Total collected / sum of `due_amount_sar` where `is_due` | `re_installments` |
| 90+ Days Overdue | Outstanding where `ageing_bucket` = 90+ | `re_installments` |
| Outstanding Ageing | Outstanding by bucket 1-30, 31-60, 61-90, 90+ | `re_installments` |
| Possession | Pending and handed-over unit counts per project | `re_possessions` |
| Handover snags, open snags, days open | `handover_snags`, `open_snags`, `avg_snag_days_open`, linked through `construction_project_id` | `con_hse_quality`, `re_inventory_summary` |

Not available: customer tickets and CSAT. No table holds them.

## Executive

| KPI | Formula | Source |
|---|---|---|
| Contract Value, Budget, Actual Cost, Earned Value | Sums of `contract_value_sar`, `budget_sar`, `actual_cost_sar`, `earned_value_sar` | `con_project_scorecard` |
| Portfolio CPI | Total earned value / total actual cost | `con_project_scorecard` |
| Portfolio SPI | Total earned value / total planned value | `con_project_scorecard` |
| Cost overrun % (per project) | (actual cost - earned value) / earned value | `con_project_scorecard` |
| Cost flag | Red above +5%, amber above 0% | threshold set in `ExecutiveView.tsx` |
| Schedule flag | Red at -20 pts or worse, amber -10 to -20 | threshold set in `ExecutiveView.tsx` |
| Delayed / At Risk counts | Count by `health_status` | `con_project_scorecard` |
| Concentration by city or type | Sum of `contract_value_sar` per group / total | `con_project_scorecard` |

Executive tabs not built yet: Cash & Liquidity, Strategy & Growth, Capital Allocation, and the
early-warning indicators. Candidate tables: `fin_cashflow_liquidity_monthly`,
`fin_company_pnl_monthly`, `fin_capital_value_kpi`, `risk_early_warning_monthly`,
`re_land_bank`, `re_loan_pipeline`.

## Open definitions to confirm with the business

- Collection Rate: collected / due to date (used) versus collected / bookings.
- Cost overrun: actual cost against earned value (used) versus against budget.
- Red and amber thresholds above are working values, not company policy.
