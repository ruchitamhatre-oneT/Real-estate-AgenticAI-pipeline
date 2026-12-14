# Gold layer data dictionary

Generated from Athena information_schema on 2026-12-09. Catalog `s3tablescatalog/re-lakehouse-ot`, database `gold`.

## Domain summary

| Domain | Tables | Columns |
|---|---|---|
| Compliance | 1 | 20 |
| Construction | 8 | 101 |
| Finance | 5 | 61 |
| Real Estate Sales | 13 | 164 |
| Risk | 1 | 7 |
| **Total** | **28** | **353** |

## Table index

| Table | Domain | Columns | Rows | Used by dashboard |
|---|---|---|---|---|
| `cmp_rera_compliance` | Compliance | 20 | 6 | Not used yet |
| `con_cost_monthly` | Construction | 6 | 1730 | Not used yet |
| `con_delay_drivers` | Construction | 17 | 135 | Not used yet |
| `con_hse_quality` | Construction | 16 | 15 | Post-Sales (Customer Service snags) |
| `con_milestones` | Construction | 11 | 135 | Not used yet |
| `con_project_scorecard` | Construction | 21 | 15 | Overview, Projects, Executive, Post-Sales (Construction, Customer Service status) |
| `con_schedule_kpi` | Construction | 11 | 15 | Not used yet |
| `con_scurve_monthly` | Construction | 5 | 356 | Not used yet |
| `con_vendor_scorecard` | Construction | 14 | 30 | Not used yet |
| `fin_capital_value_kpi` | Finance | 7 | 15 | Not used yet |
| `fin_cashflow_liquidity_monthly` | Finance | 8 | 34 | Not used yet |
| `fin_company_pnl_monthly` | Finance | 19 | 34 | Not used yet |
| `fin_project_cashflow` | Finance | 10 | 132 | Not used yet |
| `fin_project_kpi_monthly` | Finance | 17 | 356 | Not used yet |
| `re_absorption_monthly` | Real Estate Sales | 8 | 98 | Not used yet |
| `re_cancellation_drivers` | Real Estate Sales | 12 | 265 | Not used yet |
| `re_channel_roi` | Real Estate Sales | 13 | 801 | Not used yet |
| `re_collections_monthly` | Real Estate Sales | 5 | 328 | Overview (trend) |
| `re_demand_to_receipt` | Real Estate Sales | 18 | 169 | Not used yet |
| `re_installments` | Real Estate Sales | 14 | 1606 | Post-Sales (Collections), Overview |
| `re_inventory_summary` | Real Estate Sales | 14 | 24 | Pre-Sales, Overview, Post-Sales (project names) |
| `re_land_bank` | Real Estate Sales | 22 | 8 | Not used yet |
| `re_loan_pipeline` | Real Estate Sales | 16 | 168 | Not used yet |
| `re_possessions` | Real Estate Sales | 10 | 250 | Post-Sales (Possession), Overview |
| `re_price_vs_market` | Real Estate Sales | 13 | 72 | Not used yet |
| `re_sales_funnel` | Real Estate Sales | 10 | 4375 | Pre-Sales, Overview |
| `re_sales_monthly` | Real Estate Sales | 9 | 98 | Pre-Sales, Overview (trend) |
| `risk_early_warning_monthly` | Risk | 7 | 24 | Not used yet |

## Compliance

### `cmp_rera_compliance`

RERA regulatory compliance tracking. Rows: 6.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `regulator` | varchar |
| 4 | `registration_no` | varchar |
| 5 | `registration_date` | date |
| 6 | `valid_until` | date |
| 7 | `days_to_expiry` | integer |
| 8 | `extension_count` | integer |
| 9 | `escrow_pct` | decimal(5,2) |
| 10 | `next_progress_report_due` | date |
| 11 | `days_to_progress_report` | integer |
| 12 | `forecast_possession_date` | date |
| 13 | `possession_after_validity` | integer |
| 14 | `approvals_total` | bigint |
| 15 | `approvals_granted` | bigint |
| 16 | `approvals_pending` | bigint |
| 17 | `approvals_not_applied` | bigint |
| 18 | `approvals_expiring_180d` | bigint |
| 19 | `max_days_pending` | integer |
| 20 | `compliance_status` | varchar |

## Construction

### `con_cost_monthly`

Monthly construction cost by category. Rows: 1730.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `cost_month` | date |
| 3 | `cost_category` | varchar |
| 4 | `actual_cost_sar` | decimal(28,2) |
| 5 | `txn_count` | bigint |
| 6 | `budget_sar` | decimal(18,2) |

### `con_delay_drivers`

Root cause analysis of construction delays. Rows: 135.

| # | Column | Type |
|---|---|---|
| 1 | `activity_id` | varchar |
| 2 | `project_id` | varchar |
| 3 | `project_name` | varchar |
| 4 | `phase` | varchar |
| 5 | `weight_pct` | decimal(5,2) |
| 6 | `planned_start` | date |
| 7 | `planned_end` | date |
| 8 | `actual_start` | date |
| 9 | `actual_end` | date |
| 10 | `planned_pct_complete` | decimal(5,2) |
| 11 | `actual_pct_complete` | decimal(5,2) |
| 12 | `progress_gap_pts` | decimal(7,2) |
| 13 | `project_pts_lost` | decimal(7,2) |
| 14 | `start_delay_days` | integer |
| 15 | `finish_delay_days` | integer |
| 16 | `delay_status` | varchar |
| 17 | `project_change_order_days` | bigint |

### `con_hse_quality`

Health, Safety & Environment quality metrics. Rows: 15.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `manhours` | bigint |
| 4 | `incidents` | bigint |
| 5 | `recordable_incidents` | bigint |
| 6 | `lost_time_injuries` | bigint |
| 7 | `lost_days` | bigint |
| 8 | `ltifr_per_million_hrs` | decimal(8,3) |
| 9 | `trir_per_200k_hrs` | decimal(8,3) |
| 10 | `inspections` | bigint |
| 11 | `failed_inspections` | bigint |
| 12 | `first_pass_pct` | decimal(5,1) |
| 13 | `rework_cost_sar` | decimal(18,2) |
| 14 | `handover_snags` | bigint |
| 15 | `open_snags` | bigint |
| 16 | `avg_snag_days_open` | decimal(6,1) |

### `con_milestones`

Project milestone tracking with planned vs actual dates. Rows: 135.

| # | Column | Type |
|---|---|---|
| 1 | `milestone_id` | varchar |
| 2 | `project_id` | varchar |
| 3 | `project_name` | varchar |
| 4 | `milestone_name` | varchar |
| 5 | `planned_date` | date |
| 6 | `forecast_date` | date |
| 7 | `actual_date` | date |
| 8 | `status` | varchar |
| 9 | `is_due` | integer |
| 10 | `on_time_flag` | integer |
| 11 | `delay_days` | integer |

### `con_project_scorecard`

Overall project health scorecard with schedule, cost, quality KPIs. Rows: 15.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `project_type` | varchar |
| 4 | `city` | varchar |
| 5 | `status` | varchar |
| 6 | `contract_value_sar` | decimal(18,2) |
| 7 | `budget_sar` | decimal(18,2) |
| 8 | `planned_progress_pct` | decimal(7,2) |
| 9 | `actual_progress_pct` | decimal(7,2) |
| 10 | `schedule_variance_pts` | decimal(7,2) |
| 11 | `planned_value_sar` | decimal(18,2) |
| 12 | `earned_value_sar` | decimal(18,2) |
| 13 | `actual_cost_sar` | decimal(18,2) |
| 14 | `spi` | decimal(6,3) |
| 15 | `cpi` | decimal(6,3) |
| 16 | `budget_variance_sar` | decimal(18,2) |
| 17 | `budget_used_pct` | decimal(7,2) |
| 18 | `planned_end_date` | date |
| 19 | `forecast_end_date` | date |
| 20 | `delay_days` | integer |
| 21 | `health_status` | varchar |

### `con_schedule_kpi`

Schedule performance index and critical path KPIs. Rows: 15.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `project_type` | varchar |
| 4 | `city` | varchar |
| 5 | `planned_progress_pct` | decimal(7,2) |
| 6 | `actual_progress_pct` | decimal(7,2) |
| 7 | `schedule_variance_pts` | decimal(7,2) |
| 8 | `schedule_flag` | varchar |
| 9 | `spi` | decimal(6,3) |
| 10 | `delay_days` | integer |
| 11 | `overall_rag` | varchar |

### `con_scurve_monthly`

Monthly S-curve: planned vs actual progress. Rows: 356.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `month` | date |
| 3 | `planned_cum_pct` | decimal(5,2) |
| 4 | `actual_cum_pct` | decimal(5,2) |
| 5 | `variance_pts` | decimal(6,2) |

### `con_vendor_scorecard`

Vendor/contractor performance scorecard. Rows: 30.

| # | Column | Type |
|---|---|---|
| 1 | `vendor_id` | varchar |
| 2 | `vendor_name` | varchar |
| 3 | `vendor_category` | varchar |
| 4 | `rating` | integer |
| 5 | `po_count` | bigint |
| 6 | `delivered` | bigint |
| 7 | `delivered_on_time` | bigint |
| 8 | `on_time_pct` | decimal(5,1) |
| 9 | `avg_days_late_when_late` | decimal(6,1) |
| 10 | `pending_pos` | bigint |
| 11 | `po_value_sar` | decimal(18,2) |
| 12 | `spend_sar` | decimal(18,2) |
| 13 | `projects_served` | bigint |
| 14 | `delivery_grade` | varchar |

## Finance

### `fin_capital_value_kpi`

Capital value and GDV KPIs. Rows: 15.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `as_of_month` | date |
| 4 | `ltm_gross_profit_sar` | decimal(18,2) |
| 5 | `nopat_proxy_sar` | decimal(18,2) |
| 6 | `invested_capital_sar` | decimal(18,2) |
| 7 | `project_roic_pct` | decimal(8,2) |

### `fin_cashflow_liquidity_monthly`

Liquidity metrics (description to confirm). Rows: 34.

| # | Column | Type |
|---|---|---|
| 1 | `month` | date |
| 2 | `collections_sar` | decimal(18,2) |
| 3 | `construction_cost_sar` | decimal(18,2) |
| 4 | `opex_estimate_sar` | decimal(18,2) |
| 5 | `escrow_net_sar` | decimal(18,2) |
| 6 | `net_cash_flow_sar` | decimal(18,2) |
| 7 | `cumulative_net_cash_flow_sar` | decimal(18,2) |
| 8 | `net_burn_3m_sar` | decimal(18,2) |

### `fin_company_pnl_monthly`

Company-wide P&L (description to confirm). Rows: 34.

| # | Column | Type |
|---|---|---|
| 1 | `month` | date |
| 2 | `revenue_sar` | decimal(18,2) |
| 3 | `direct_cost_sar` | decimal(18,2) |
| 4 | `gross_profit_sar` | decimal(18,2) |
| 5 | `payroll_sar` | decimal(18,2) |
| 6 | `sales_marketing_sar` | decimal(18,2) |
| 7 | `ga_sar` | decimal(18,2) |
| 8 | `ebitda_sar` | decimal(18,2) |
| 9 | `da_sar` | decimal(18,2) |
| 10 | `ebit_sar` | decimal(18,2) |
| 11 | `interest_sar` | decimal(18,2) |
| 12 | `profit_before_tax_sar` | decimal(18,2) |
| 13 | `tax_zakat_sar` | decimal(18,2) |
| 14 | `net_income_sar` | decimal(18,2) |
| 15 | `gross_margin_pct` | decimal(6,2) |
| 16 | `ebitda_margin_pct` | decimal(6,2) |
| 17 | `net_margin_pct` | decimal(6,2) |
| 18 | `prior_year_revenue_sar` | decimal(18,2) |
| 19 | `revenue_yoy_pct` | decimal(8,2) |

### `fin_project_cashflow`

(description not provided). Rows: 132.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `month` | date |
| 4 | `collections_sar` | decimal(18,2) |
| 5 | `escrow_deposits_sar` | decimal(18,2) |
| 6 | `escrow_withdrawals_sar` | decimal(18,2) |
| 7 | `escrow_net_sar` | decimal(18,2) |
| 8 | `construction_cost_sar` | decimal(18,2) |
| 9 | `net_cash_sar` | decimal(18,2) |
| 10 | `construction_progress_pct` | decimal(5,2) |

### `fin_project_kpi_monthly`

Monthly project financial KPIs (description to confirm). Rows: 356.

| # | Column | Type |
|---|---|---|
| 1 | `project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `project_type` | varchar |
| 4 | `month` | date |
| 5 | `budget_sar` | decimal(18,2) |
| 6 | `markup_pct` | decimal(2,2) |
| 7 | `direct_cost_sar` | decimal(18,2) |
| 8 | `revenue_sar` | decimal(18,2) |
| 9 | `budget_revenue_sar` | decimal(18,2) |
| 10 | `gross_profit_sar` | decimal(18,2) |
| 11 | `gross_margin_pct` | decimal(6,2) |
| 12 | `revenue_vs_budget_sar` | decimal(18,2) |
| 13 | `revenue_vs_budget_pct` | decimal(8,2) |
| 14 | `cost_incurred_to_date_sar` | decimal(18,2) |
| 15 | `actual_cum_pct` | decimal(5,2) |
| 16 | `eac_sar` | decimal(18,2) |
| 17 | `cost_overrun_pct` | decimal(8,2) |

## Real Estate Sales

### `re_absorption_monthly`

Monthly inventory absorption rate. Rows: 98.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `booking_month` | date |
| 3 | `total_units` | bigint |
| 4 | `units_sold` | bigint |
| 5 | `absorption_pct_of_stock` | decimal(6,2) |
| 6 | `area_sold_sqm` | decimal(20,2) |
| 7 | `sales_value_sar` | decimal(28,2) |
| 8 | `achieved_rate_sar_per_sqm` | decimal(12,2) |

### `re_cancellation_drivers`

Booking cancellation root cause analysis. Rows: 265.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `booking_month` | date |
| 3 | `unit_type` | varchar |
| 4 | `financing` | varchar |
| 5 | `payment_plan` | varchar |
| 6 | `discount_band` | varchar |
| 7 | `agent_type` | varchar |
| 8 | `bookings` | bigint |
| 9 | `cancellations` | bigint |
| 10 | `cancelled_value_sar` | decimal(28,2) |
| 11 | `avg_days_to_cancel` | double |
| 12 | `home_loans_rejected` | bigint |

### `re_channel_roi`

Sales channel ROI and performance. Rows: 801.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `lead_source` | varchar |
| 3 | `lead_month` | date |
| 4 | `leads` | bigint |
| 5 | `bookings` | bigint |
| 6 | `lead_to_booking_pct` | decimal(5,2) |
| 7 | `booking_value_sar` | decimal(18,2) |
| 8 | `marketing_spend_sar` | decimal(18,2) |
| 9 | `sales_commission_sar` | decimal(18,2) |
| 10 | `channel_cost_sar` | decimal(18,2) |
| 11 | `cost_per_lead_sar` | decimal(12,2) |
| 12 | `cost_per_booking_sar` | decimal(14,2) |
| 13 | `cost_pct_of_sales` | decimal(6,3) |

### `re_collections_monthly`

Monthly collections vs demand. Rows: 328.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `receipt_month` | date |
| 3 | `payment_mode` | varchar |
| 4 | `receipts_count` | bigint |
| 5 | `collected_sar` | decimal(28,2) |

### `re_demand_to_receipt`

Demand-to-receipt pipeline tracking. Rows: 169.

| # | Column | Type |
|---|---|---|
| 1 | `demand_id` | varchar |
| 2 | `booking_id` | varchar |
| 3 | `re_project_id` | varchar |
| 4 | `schedule_id` | varchar |
| 5 | `milestone_id` | varchar |
| 6 | `milestone_name` | varchar |
| 7 | `milestone_achieved_date` | date |
| 8 | `demand_date` | date |
| 9 | `days_milestone_to_demand` | integer |
| 10 | `due_date` | date |
| 11 | `demand_amount_sar` | decimal(18,2) |
| 12 | `collected_sar` | decimal(18,2) |
| 13 | `outstanding_sar` | decimal(18,2) |
| 14 | `last_receipt_date` | date |
| 15 | `days_demand_to_receipt` | integer |
| 16 | `is_due` | boolean |
| 17 | `days_past_due` | integer |
| 18 | `ageing_bucket` | varchar |

### `re_installments`

Customer installment schedule and collections. Rows: 1606.

| # | Column | Type |
|---|---|---|
| 1 | `schedule_id` | varchar |
| 2 | `booking_id` | varchar |
| 3 | `re_project_id` | varchar |
| 4 | `installment_no` | integer |
| 5 | `milestone` | varchar |
| 6 | `due_date` | date |
| 7 | `due_amount_sar` | decimal(18,2) |
| 8 | `is_due` | boolean |
| 9 | `collected_amount_sar` | decimal(28,2) |
| 10 | `outstanding_sar` | decimal(29,2) |
| 11 | `last_receipt_date` | date |
| 12 | `days_past_due` | integer |
| 13 | `ageing_bucket` | varchar |
| 14 | `days_to_collect` | integer |

### `re_inventory_summary`

Unit inventory summary by project and type. Rows: 24.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `construction_project_id` | varchar |
| 4 | `city` | varchar |
| 5 | `launch_date` | date |
| 6 | `unit_type` | varchar |
| 7 | `total_units` | bigint |
| 8 | `units_sold` | bigint |
| 9 | `units_available` | bigint |
| 10 | `units_blocked` | bigint |
| 11 | `total_area_sqm` | decimal(20,2) |
| 12 | `sold_area_sqm` | decimal(22,2) |
| 13 | `gdv_sar` | decimal(28,2) |
| 14 | `sold_value_sar` | decimal(28,2) |

### `re_land_bank`

Land bank details and development pipeline. Rows: 8.

| # | Column | Type |
|---|---|---|
| 1 | `land_parcel_id` | varchar |
| 2 | `parcel_name` | varchar |
| 3 | `city` | varchar |
| 4 | `district` | varchar |
| 5 | `parcel_status` | varchar |
| 6 | `land_area_sqm` | decimal(12,2) |
| 7 | `permitted_far` | decimal(5,2) |
| 8 | `buildable_area_sqm` | decimal(14,2) |
| 9 | `acquisition_mode` | varchar |
| 10 | `acquisition_date` | date |
| 11 | `acquisition_cost_sar` | decimal(18,2) |
| 12 | `jda_partner` | varchar |
| 13 | `jda_share_pct` | decimal(5,2) |
| 14 | `title_status` | varchar |
| 15 | `spv_name` | varchar |
| 16 | `re_project_id` | varchar |
| 17 | `project_name` | varchar |
| 18 | `saleable_area_sqm` | decimal(20,2) |
| 19 | `gdv_sar` | decimal(28,2) |
| 20 | `sold_value_sar` | decimal(28,2) |
| 21 | `land_cost_per_saleable_sqm` | decimal(12,2) |
| 22 | `land_cost_pct_of_gdv` | decimal(6,2) |

### `re_loan_pipeline`

Home loan pipeline and conversion. Rows: 168.

| # | Column | Type |
|---|---|---|
| 1 | `loan_id` | varchar |
| 2 | `booking_id` | varchar |
| 3 | `re_project_id` | varchar |
| 4 | `booking_status` | varchar |
| 5 | `agreement_value_sar` | decimal(18,2) |
| 6 | `bank_name` | varchar |
| 7 | `loan_status` | varchar |
| 8 | `applied_date` | date |
| 9 | `sanction_date` | date |
| 10 | `days_to_sanction` | integer |
| 11 | `days_since_applied` | integer |
| 12 | `sanctioned_amount_sar` | decimal(18,2) |
| 13 | `disbursed_amount_sar` | decimal(18,2) |
| 14 | `undisbursed_sar` | decimal(18,2) |
| 15 | `loan_to_value_pct` | decimal(5,1) |
| 16 | `last_disbursal_date` | date |

### `re_possessions`

(description not provided). Rows: 250.

| # | Column | Type |
|---|---|---|
| 1 | `handover_id` | varchar |
| 2 | `booking_id` | varchar |
| 3 | `unit_id` | varchar |
| 4 | `re_project_id` | varchar |
| 5 | `planned_possession_date` | date |
| 6 | `forecast_possession_date` | date |
| 7 | `actual_handover_date` | date |
| 8 | `handover_status` | varchar |
| 9 | `days_to_possession` | integer |
| 10 | `possession_window` | varchar |

### `re_price_vs_market`

(description not provided). Rows: 72.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `project_name` | varchar |
| 3 | `city` | varchar |
| 4 | `segment` | varchar |
| 5 | `quarter_start` | date |
| 6 | `market_rate_sar_per_sqm` | decimal(12,2) |
| 7 | `our_list_rate_sar_per_sqm` | decimal(12,2) |
| 8 | `our_achieved_rate_sar_per_sqm` | decimal(12,2) |
| 9 | `our_bookings` | bigint |
| 10 | `list_premium_pct` | decimal(6,2) |
| 11 | `achieved_premium_pct` | decimal(6,2) |
| 12 | `market_units_sold` | integer |
| 13 | `market_unsold_units` | integer |

### `re_sales_funnel`

(description not provided). Rows: 4375.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `lead_month` | date |
| 3 | `source` | varchar |
| 4 | `agent_id` | varchar |
| 5 | `leads` | bigint |
| 6 | `qualified` | bigint |
| 7 | `site_visit` | bigint |
| 8 | `negotiation` | bigint |
| 9 | `booked` | bigint |
| 10 | `lost` | bigint |

### `re_sales_monthly`

(description not provided). Rows: 98.

| # | Column | Type |
|---|---|---|
| 1 | `re_project_id` | varchar |
| 2 | `booking_month` | date |
| 3 | `bookings_count` | bigint |
| 4 | `cancellations_count` | bigint |
| 5 | `units_sold` | bigint |
| 6 | `booking_value_sar` | decimal(28,2) |
| 7 | `cancelled_value_sar` | decimal(28,2) |
| 8 | `area_sold_sqm` | decimal(22,2) |
| 9 | `avg_discount_pct` | decimal(5,2) |

## Risk

### `risk_early_warning_monthly`

Monthly early warning risk indicators. Rows: 24.

| # | Column | Type |
|---|---|---|
| 1 | `indicator` | varchar |
| 2 | `dimension_type` | varchar |
| 3 | `dimension_value` | varchar |
| 4 | `numerator_sar` | decimal(18,2) |
| 5 | `denominator_sar` | decimal(18,2) |
| 6 | `value_pct` | decimal(7,2) |
| 7 | `basis` | varchar |
