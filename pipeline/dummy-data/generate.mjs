// Generates DUMMY data for dashboard sections that have no source yet.
// It first reads REAL numbers from the gold/silver tables (P&L, cash flow, funnel, bookings, scorecard)
// and scales the dummy data to them, so the two reconcile. Every row carries data_origin so dummy data can
// never be mistaken for real data. Deterministic: same inputs give the same files.
//
// Run from the project root (needs the AWS keys in .env):
//   node --no-warnings --env-file=.env pipeline/dummy-data/generate.mjs
// Output: pipeline/dummy-data/raw/<domain>/<topic>/<topic>.csv  (mirrors the S3 raw layout)
import { AthenaClient, StartQueryExecutionCommand, GetQueryExecutionCommand, GetQueryResultsCommand } from "@aws-sdk/client-athena";
import { mkdirSync, writeFileSync } from "node:fs";

const TODAY = "2026-12-09"; // date the dummy "status as of" values refer to
const DS = process.env.ATHENA_DATA_SOURCE || "s3tablescatalog/re-lakehouse-ot";
const athena = new AthenaClient({ region: process.env.AWS_REGION });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (schema, t) => `"${DS}"."${schema}"."${t}"`;

async function q(sql) {
  const { QueryExecutionId } = await athena.send(new StartQueryExecutionCommand({ QueryString: sql, WorkGroup: process.env.ATHENA_WORKGROUP || "primary" }));
  for (;;) {
    const { QueryExecution: e } = await athena.send(new GetQueryExecutionCommand({ QueryExecutionId }));
    if (e.Status.State === "SUCCEEDED") break;
    if (["FAILED", "CANCELLED"].includes(e.Status.State)) throw new Error(e.Status.StateChangeReason);
    await sleep(400);
  }
  const rows = [];
  let NextToken, cols, first = true;
  do {
    const r = await athena.send(new GetQueryResultsCommand({ QueryExecutionId, NextToken }));
    cols ??= r.ResultSet.ResultSetMetadata.ColumnInfo;
    let d = r.ResultSet.Rows;
    if (first) { d = d.slice(1); first = false; }
    d.forEach((row) => {
      const o = {};
      row.Data.forEach((c, i) => {
        const v = c.VarCharValue;
        o[cols[i].Name] = v === undefined ? null : /decimal|double|bigint|integer/.test(cols[i].Type) ? Number(v) : v;
      });
      rows.push(o);
    });
    NextToken = r.NextToken;
  } while (NextToken);
  return rows;
}

// ---------- helpers ----------
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(20261209);
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const between = (a, b) => a + R() * (b - a);
const r2 = (n) => Math.round(n * 100) / 100;
const r0 = Math.round;
const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const csvCell = (v) => (v === null || v === undefined ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const written = [];
function write(domain, topic, rows) {
  const dir = `pipeline/dummy-data/raw/${domain}/${topic}`;
  mkdirSync(dir, { recursive: true });
  const cols = Object.keys(rows[0]);
  writeFileSync(`${dir}/${topic}.csv`, [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n");
  written.push(`${domain}/${topic}: ${rows.length} rows`);
}
const D = "dummy";

// ---------- read REAL numbers ----------
const pnl = await q(`SELECT * FROM ${T("gold", "fin_company_pnl_monthly")} ORDER BY month`);
const cf = await q(`SELECT * FROM ${T("gold", "fin_cashflow_liquidity_monthly")} ORDER BY month`);
const sc = await q(`SELECT * FROM ${T("gold", "con_project_scorecard")}`);
const fun = (await q(`SELECT sum(leads) leads, sum(booked) booked FROM ${T("gold", "re_sales_funnel")} WHERE lead_month >= DATE '2026-01-01'`))[0];
const inst = (await q(`SELECT sum(CASE WHEN is_due THEN due_amount_sar END) due, sum(collected_amount_sar) coll FROM ${T("gold", "re_installments")}`))[0];
const bookings = await q(`SELECT booking_id, customer_id, unit_id, re_project_id, CAST(booking_date AS varchar) booking_date FROM ${T("silver", "re_bookings")} WHERE booking_status = 'Active' ORDER BY booking_id`);
const land = await q(`SELECT city, sum(gdv_sar) gdv FROM ${T("gold", "re_land_bank")} GROUP BY city`);
const inv = await q(`SELECT city, CAST(min(launch_date) AS varchar) first_launch FROM ${T("gold", "re_inventory_summary")} GROUP BY city`);

const DATA_END = cf[cf.length - 1].month; // last month with actual cash flow
const ltm = (rows, key) => rows.filter((r) => r.month <= DATA_END).slice(-12).reduce((s, r) => s + (r[key] || 0), 0);
const LTM_REV = ltm(pnl, "revenue_sar");
const LTM_EBITDA = ltm(pnl, "ebitda_sar");
const LTM_INTEREST = ltm(pnl, "interest_sar");

// ---------- finance/cash_position + debt_facilities ----------
const n = cf.length;
const DEBT_TARGET = LTM_INTEREST / 0.069; // blended rate about 6.9% so debt reconciles with P&L interest
let cash = 0, debt = 0;
const cashRows = [];
cf.forEach((m, i) => {
  const outflow = (m.construction_cost_sar || 0) + (m.opex_estimate_sar || 0);
  const trail = cf.slice(Math.max(0, i - 2), i + 1).reduce((s, x) => s + (x.construction_cost_sar || 0) + (x.opex_estimate_sar || 0), 0) / Math.min(3, i + 1);
  const minCash = r2(2.0 * trail);
  const newDebt = DEBT_TARGET * smooth((i + 1) / n);
  const dDebt = newDebt - debt;
  const opening = cash;
  const pre = opening + m.net_cash_flow_sar + dDebt;
  const equity = Math.max(0, minCash * 1.08 - pre);
  cash = pre + equity;
  debt = newDebt;
  cashRows.push({
    month: m.month, opening_cash_sar: r2(opening), net_cash_flow_sar: r2(m.net_cash_flow_sar),
    debt_drawdown_sar: r2(Math.max(0, dDebt)), debt_repayment_sar: r2(Math.max(0, -dDebt)), equity_injection_sar: r2(equity),
    closing_cash_sar: r2(cash), minimum_cash_required_sar: minCash, avg_monthly_outflow_3m_sar: r2(trail), debt_balance_sar: r2(debt), data_origin: D,
  });
});
write("finance", "cash_position", cashRows);

const finalDebt = debt;
const fac = [
  ["FAC01", "Term Loan A", "Bank A", "Term loan", 0.30, 1.0, 7.2, "2028-04-30"],
  ["FAC02", "Revolving Credit Facility", "Bank B", "Revolver", 0.20, 0.46, 6.9, "2027-10-31"],
  ["FAC03", "Murabaha Facility", "Islamic Bank C", "Murabaha", 0.25, 0.72, 7.1, "2028-01-31"],
  ["FAC04", "Project Finance - Residential", "Bank D", "Project finance", 0.15, 0.64, 7.6, "2027-07-31"],
  ["FAC05", "Sukuk (Private Placement)", "Institutional Investors", "Sukuk", 0.10, 1.0, 6.5, "2028-11-30"],
].map(([id, name, lender, type, w, util, rate, mat]) => {
  const drawn = finalDebt * w;
  return { facility_id: id, facility_name: name, lender, facility_type: type, limit_sar: r2(drawn / util), drawn_sar: r2(drawn), interest_rate_pct: rate, maturity_date: mat, as_of_date: DATA_END, data_origin: D };
});
write("finance", "debt_facilities", fac);

// ---------- finance/capex_monthly ----------
const capexBase = 0.0022 * LTM_REV;
const cats = [["Land & Plots", 0.38], ["Sales Centres & Show Units", 0.22], ["IT & Digital", 0.2], ["Plant & Equipment", 0.2]];
const capex = [];
const months2026 = cf.filter((m) => m.month >= "2026-01-01").map((m) => m.month);
months2026.forEach((month, i) => {
  cats.forEach(([cat, w]) => {
    const budget = capexBase * w;
    const lumpy = cat === "Land & Plots" && [1, 4, 8].includes(i) ? between(2.2, 3.4) : 1;
    capex.push({ month, category: cat, budget_sar: r2(budget), actual_sar: r2(budget * lumpy * between(0.8, 1.12)), data_origin: D });
  });
});
write("finance", "capex_monthly", capex);

// ---------- finance/valuation_inputs ----------
write("finance", "valuation_inputs", months2026.map((month, i) => ({
  month, ev_ebitda_multiple: r2(7.4 + 0.9 * (i / Math.max(1, months2026.length - 1))), wacc_pct: 9.5, cost_of_equity_pct: 12.4,
  pre_tax_cost_of_debt_pct: 6.9, tax_rate_pct: 20.0, data_origin: D,
})));

// ---------- finance/acquisitions ----------
const acq = [
  ["ACQ01", "Madinah Land Bank - Plot M7", "Land bank", "Madinah", "2026-01-20", "Phase 1 launched", 0.009, 24, 26, null, null],
  ["ACQ02", "Madinah Central JV (40% stake)", "JV stake", "Madinah", "2026-05-12", "Integration", 0.025, 21, 17, 0.0060, 0.0011],
  ["ACQ03", "Abha Mountain Resort Land", "Land bank", "Abha", "2026-09-18", "Closing (forecast)", 0.0095, 19, 19, null, null],
  ["ACQ04", "Contracting Co. Acquisition (100%)", "Company", "Riyadh", "2025-08-25", "Operating", 0.032, 18, 20, 0.04, 0.0048],
].map(([id, name, type, city, closed, status, price, irrClose, irrNow, rev, ebitda]) => ({
  acquisition_id: id, name, acquisition_type: type, city, closed_date: closed, status,
  price_sar: r0(price * LTM_REV), irr_at_close_pct: irrClose, current_irr_pct: irrNow,
  revenue_fy_sar: rev === null ? null : r0(rev * LTM_REV), ebitda_fy_sar: ebitda === null ? null : r0(ebitda * LTM_REV), data_origin: D,
}));
write("finance", "acquisitions", acq);

// ---------- corporate/fy_targets (FY = calendar year 2026) ----------
const pnl26 = pnl.filter((m) => m.month >= "2026-01-01");
const ytd = pnl26.filter((m) => m.month <= DATA_END);
const sumK = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
const monthsLeft = 12 - ytd.length;
const fullYear = (k) => pnl26.length === 12 ? sumK(pnl26, k) : sumK(ytd, k) + monthsLeft * (sumK(ytd.slice(-3), k) / 3);
const wProg = sc.reduce((s, p) => s + p.actual_progress_pct * p.budget_sar, 0) / sc.reduce((s, p) => s + p.budget_sar, 0);
const kp = [
  ["Revenue", "Growth", "SAR", sumK(ytd, "revenue_sar"), fullYear("revenue_sar"), 1.04],
  ["EBITDA", "Performance", "SAR", sumK(ytd, "ebitda_sar"), fullYear("ebitda_sar"), 1.03],
  ["EBITDA margin", "Performance", "%", (100 * sumK(ytd, "ebitda_sar")) / sumK(ytd, "revenue_sar"), (100 * fullYear("ebitda_sar")) / fullYear("revenue_sar"), 1.0],
  ["Leads generated", "Customer Acquisition", "count", fun.leads, fun.leads * 1.12, 1.0],
  ["Bookings (contracts)", "Customer Acquisition", "count", fun.booked, fun.booked * 1.15, 1.18],
  ["Lead-to-booking conversion", "Customer Acquisition", "%", (100 * fun.booked) / fun.leads, (100 * fun.booked) / fun.leads, 1.22],
  ["Collection rate (collected / due)", "Cash", "%", (100 * inst.coll) / inst.due, (100 * inst.coll) / inst.due + 4, 1.12],
  ["Construction progress (budget-weighted)", "Delivery", "%", wProg, Math.min(100, wProg + 6), 1.12],
].map(([name, cat, unit, ytdV, outlook, tf], i) => {
  // Rates that cannot exceed 100% (collection rate, construction progress) are capped at 100.
  const cap = (v) => (unit === "%" && (cat === "Cash" || cat === "Delivery") ? Math.min(100, v) : v);
  return {
    fy: 2026, kpi_code: `T${String(i + 1).padStart(2, "0")}`, kpi_name: name, category: cat, unit,
    fy_target: r2(cap(outlook * tf)), ytd_actual: r2(ytdV), fy_outlook: r2(outlook), fy_plus2_target: r2(cap(outlook * tf * 1.45)), as_of_date: DATA_END, data_origin: D,
  };
});
write("corporate", "fy_targets", kp);

// ---------- corporate/strategic_initiatives ----------
const ini = [
  ["Madinah Market Entry", "Market Expansion", "Chief Strategy Officer", "2026-01-05", "2027-03-31", 72, 18e6],
  ["Madinah Central JV Integration", "M&A Integration", "CFO", "2026-05-01", "2027-01-31", 68, 9e6],
  ["ERP & Project Controls Platform", "Digital", "CIO", "2025-12-01", "2027-02-28", 66, 22e6],
  ["Customer Portal & CRM Upgrade", "Customer Acquisition", "Chief Commercial Officer", "2026-02-01", "2026-12-31", 86, 7e6],
  ["Broker Partnership Programme", "Customer Acquisition", "Chief Commercial Officer", "2026-03-01", "2026-11-30", 92, 4e6],
  ["Procurement Savings (Bulk Contracts)", "Cost Efficiency", "Chief Procurement Officer", "2026-01-01", "2026-09-30", 100, 3e6],
  ["Modular Construction Pilot", "Innovation", "Chief Operating Officer", "2026-04-01", "2027-04-30", 18, 12e6],
  ["Green Building Certification Programme", "ESG", "Head of Sustainability", "2026-02-01", "2026-12-31", 82, 5e6],
  ["RCF Extension & Debt Refinancing", "Capital Structure", "Treasurer", "2026-06-01", "2027-01-31", 74, 2e6],
  ["Collections Automation", "Cash Management", "Head of Finance Ops", "2026-03-01", "2026-12-15", 86, 3.5e6],
].map(([name, cat, owner, start, end, done, budget], i) => {
  const timePct = Math.max(0, Math.min(100, (100 * daysBetween(start, TODAY)) / daysBetween(start, end)));
  const status = done >= 100 ? "Completed" : done >= timePct - 10 ? "On Track" : done >= timePct - 25 ? "At Risk" : "Delayed";
  return {
    initiative_id: `INI${String(i + 1).padStart(2, "0")}`, initiative_name: name, category: cat, owner, start_date: start, end_date: end,
    percent_done: done, time_elapsed_pct: r2(timePct), budget_sar: budget, spent_sar: r0(budget * (done / 100) * between(0.9, 1.12)),
    status, as_of_date: TODAY, data_origin: D,
  };
});
write("corporate", "strategic_initiatives", ini);

// ---------- corporate/market_expansion (launched cities from REAL data, new markets are dummy) ----------
const byCity = new Map();
sc.forEach((p) => { const c = byCity.get(p.city) || { projects: 0, budget: 0 }; c.projects += 1; c.budget += p.budget_sar; byCity.set(p.city, c); });
const landBy = new Map(land.map((l) => [l.city, l.gdv]));
const launchBy = new Map(inv.map((l) => [l.city, l.first_launch]));
const expansion = [...byCity.entries()].sort((a, b) => b[1].budget - a[1].budget).map(([city, c]) => ({
  city, expansion_status: "Launched", priority: c.projects >= 3 ? "Core" : "Growth", projects: c.projects, existing_budget_sar: r0(c.budget),
  first_launch_date: launchBy.get(city) ?? null, planned_gdv_sar: landBy.has(city) ? r0(landBy.get(city)) : null, capex_committed_sar: null, data_origin: "real",
}));
[["Makkah", "Approved", "2027-03-01", 0.34, 0.006], ["Tabuk", "Under Evaluation", "2027-07-01", 0.12, 0.001], ["Yanbu", "Under Evaluation", "2027-09-01", 0.1, 0.0005], ["Taif", "Land Acquisition", "2027-05-01", 0.22, 0.004], ["Dammam", "Under Evaluation", "2027-11-01", 0.16, 0.001]]
  .filter(([city]) => !byCity.has(city))
  .forEach(([city, status, launch, gdv, capex]) => expansion.push({
    city, expansion_status: status, priority: "New Market", projects: 0, existing_budget_sar: null, first_launch_date: launch,
    planned_gdv_sar: r0(gdv * LTM_REV), capex_committed_sar: r0(capex * LTM_REV), data_origin: D,
  }));
write("corporate", "market_expansion", expansion);

// ---------- corporate/risk_indicators (definitions and thresholds; policy values are placeholders to confirm) ----------
const defs = [
  ["Gross margin - latest 3 months", "Margins", "%", "higher_is_better", 21, 19, "Average gross_margin_pct, last 3 months", "yes"],
  ["EBITDA margin - latest 3 months", "Margins", "%", "higher_is_better", 10, 8, "Average ebitda_margin_pct, last 3 months", "yes"],
  ["EBITDA margin change vs prior 3 months", "Margins", "pts", "higher_is_better", -1, -3, "Latest 3m minus prior 3m EBITDA margin", "yes"],
  ["Revenue vs budget - FY YTD", "Performance", "%", "higher_is_better", -3, -8, "Sum revenue vs sum budget_revenue (fin_project_kpi_monthly)", "yes"],
  ["Revenue forecast miss - avg abs error, latest 3 months", "Forecast", "%", "lower_is_better", 4, 8, "Needs forecast data", "no"],
  ["Cash headroom over minimum", "Liquidity", "% of minimum", "higher_is_better", 25, 10, "(closing cash - minimum) / minimum (cash_position)", "dummy"],
  ["Cash cover - months of gross outflows", "Liquidity", "months", "higher_is_better", 1.1, 0.8, "Closing cash / average monthly outflow", "dummy"],
  ["Net debt / LTM EBITDA", "Leverage", "x", "lower_is_better", 2.5, 3.5, "(debt - cash) / LTM EBITDA", "dummy"],
  ["Interest cover - LTM EBITDA / interest", "Leverage", "x", "higher_is_better", 3.5, 2.5, "LTM ebitda_sar / LTM interest_sar", "yes"],
  ["Total liquidity - months of outflows", "Liquidity", "months", "higher_is_better", 6, 4, "(cash + undrawn credit) / average monthly outflow", "dummy"],
  ["Largest city share of revenue", "Concentration", "%", "lower_is_better", 50, 70, "From risk_early_warning_monthly (city)", "yes"],
  ["Top-5 customers share of booking value", "Concentration", "%", "lower_is_better", 10, 20, "From re_bookings by customer", "yes"],
  ["Largest project share of revenue", "Concentration", "%", "lower_is_better", 20, 30, "From risk_early_warning_monthly (project)", "yes"],
  ["Overdue receivables (61+ days) as % of bookings", "Receivables", "%", "lower_is_better", 5, 10, "re_installments buckets 61-90 and 90+", "yes"],
  ["Collection rate vs due", "Receivables", "%", "higher_is_better", 80, 65, "Collected / due to date (re_installments)", "yes"],
  ["Projects delayed - share of portfolio", "Operations", "%", "lower_is_better", 15, 25, "Delayed projects / total (con_project_scorecard)", "yes"],
  ["Projects over cost - share of portfolio", "Cost", "%", "lower_is_better", 20, 35, "Projects with cost overrun above 5%", "yes"],
  ["Portfolio CPI", "Cost", "ratio", "higher_is_better", 0.97, 0.92, "Total earned value / total actual cost", "yes"],
  ["Portfolio SPI", "Performance", "ratio", "higher_is_better", 0.95, 0.9, "Total earned value / total planned value", "yes"],
  ["Lead-to-booking conversion", "Operations", "%", "higher_is_better", 3.5, 2.5, "booked / leads (re_sales_funnel)", "yes"],
  ["Open snags older than 30 days", "Operations", "count", "lower_is_better", 10, 25, "re_snags where status is open and raised more than 30 days ago", "yes"],
].map(([name, cat, unit, dir, amber, red, formula, avail], i) => ({
  indicator_id: `R${String(i + 1).padStart(2, "0")}`, indicator_name: name, category: cat, unit, direction: dir,
  amber_threshold: amber, red_threshold: red, formula_note: formula, source_available: avail, data_origin: "dummy-policy",
}));
write("corporate", "risk_indicators", defs);

// ---------- real-estate/service_tickets (customers, units and projects are REAL ids) ----------
const projMean = new Map();
const cats2 = ["Payment statement query", "Documentation request", "Snag follow-up", "Handover scheduling", "Unit modification request", "Complaint", "Title deed / registration"];
const tickets = [];
const sample = bookings.filter(() => R() < 0.22);
sample.forEach((b, i) => {
  if (!projMean.has(b.re_project_id)) projMean.set(b.re_project_id, between(3.4, 4.5));
  const opened = addDays(b.booking_date > "2026-08-01" ? b.booking_date : "2026-08-01", Math.floor(between(2, 60)));
  const openedDate = opened > TODAY ? addDays(TODAY, -Math.floor(between(1, 20))) : opened;
  const closed = R() < 0.84;
  const resDays = Math.floor(between(1, 21));
  const closedDate = closed ? addDays(openedDate, resDays) : null;
  const closedValid = closedDate && closedDate <= TODAY;
  const csat = closedValid ? Math.max(1, Math.min(5, Math.round(projMean.get(b.re_project_id) + (R() - 0.5) * 2.4 - (resDays > 14 ? 0.7 : 0)))) : null;
  tickets.push({
    ticket_id: `CS${String(i + 1).padStart(6, "0")}`, booking_id: b.booking_id, customer_id: b.customer_id, unit_id: b.unit_id, re_project_id: b.re_project_id,
    category: pick(cats2), priority: pick(["Low", "Medium", "Medium", "High"]), channel: pick(["Phone", "Portal", "Email", "Walk-in"]),
    status: closedValid ? "Closed" : "Open", opened_date: openedDate, closed_date: closedValid ? closedDate : null,
    resolution_days: closedValid ? resDays : null, csat_score: csat, data_origin: D,
  });
});
write("real-estate", "service_tickets", tickets);

// ---------- reconciliation report ----------
const last = cashRows[cashRows.length - 1];
const undrawn = fac.reduce((s, f) => s + f.limit_sar - f.drawn_sar, 0);
const report = [
  `Data end month: ${DATA_END}   (P&L rows: ${pnl.length}, cash-flow rows: ${cf.length})`,
  `LTM revenue ${r0(LTM_REV).toLocaleString()}   LTM EBITDA ${r0(LTM_EBITDA).toLocaleString()}   LTM interest ${r0(LTM_INTEREST).toLocaleString()}`,
  `Debt drawn ${r0(finalDebt).toLocaleString()} (target ${r0(DEBT_TARGET).toLocaleString()})   implied blended rate on P&L interest: ${((100 * LTM_INTEREST) / finalDebt).toFixed(2)}%`,
  `Closing cash ${r0(last.closing_cash_sar).toLocaleString()}   minimum ${r0(last.minimum_cash_required_sar).toLocaleString()}   undrawn credit ${r0(undrawn).toLocaleString()}`,
  `Net debt ${r0(finalDebt - last.closing_cash_sar).toLocaleString()}   Net debt / LTM EBITDA ${((finalDebt - last.closing_cash_sar) / LTM_EBITDA).toFixed(2)}x`,
  `Cash identity check (max abs error): ${Math.max(...cashRows.map((c) => Math.abs(c.opening_cash_sar + c.net_cash_flow_sar + c.debt_drawdown_sar - c.debt_repayment_sar + c.equity_injection_sar - c.closing_cash_sar))).toFixed(2)}`,
  `Equity injected in total: ${r0(cashRows.reduce((s, c) => s + c.equity_injection_sar, 0)).toLocaleString()}`,
  `Tickets: ${tickets.length} (${tickets.filter((t) => t.status === "Open").length} open), mean CSAT ${(tickets.filter((t) => t.csat_score).reduce((s, t) => s + t.csat_score, 0) / tickets.filter((t) => t.csat_score).length).toFixed(2)}`,
  `FY target statuses: ` + kp.map((k) => `${k.kpi_name}: outlook/target ${(100 * k.fy_outlook / k.fy_target).toFixed(0)}%`).join("; "),
  `Initiative statuses: ` + ini.map((i) => `${i.initiative_name}=${i.status}`).join("; "),
  "", "Files:", ...written,
];
writeFileSync("pipeline/dummy-data/GENERATION_REPORT.txt", report.join("\n"));
console.log(report.join("\n"));
