import "server-only";
import {
  AthenaClient,
  StartQueryExecutionCommand,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
} from "@aws-sdk/client-athena";

const DATA_SOURCE = process.env.ATHENA_DATA_SOURCE || "s3tablescatalog/re-lakehouse-ot";
const DATABASE = process.env.ATHENA_DATABASE || "gold";
const WORKGROUP = process.env.ATHENA_WORKGROUP || "primary";
const OUTPUT_S3 = process.env.ATHENA_OUTPUT_S3 || undefined;

// Only these views can be read.
export const VIEWS = new Set([
  "con_project_scorecard",
  "con_projects",
  "re_sales_monthly",
  "re_sales_funnel",
  "re_collections_monthly",
  "re_installments",
  "re_possessions",
  "re_inventory_summary",
  "re_absorption_monthly",
  "con_hse_quality",
  "fin_company_pnl_monthly",
  "fin_cashflow_liquidity_monthly",
  // Created by the pipeline in pipeline/glue/gold_new_views.py. Pages treat them as optional.
  "con_4d_progress_kpi",
  "con_4d_task_status",
  "con_4d_task_status_daily",
  "con_4d_level_progress",
  "fin_cash_position_monthly",
  "fin_debt_facilities",
  "fin_capex_monthly",
  "fin_valuation_kpi",
  "fin_acquisitions",
  "corp_fy_targets",
  "corp_strategic_initiatives",
  "corp_market_expansion",
  "risk_indicator_definitions",
  "re_customer_service_summary",
]);

const NUMERIC = new Set(["decimal", "double", "float", "integer", "int", "bigint", "smallint", "tinyint"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Keep one client and one cache across hot reloads in dev.
const g = globalThis;
g.__athena ??= { client: null, cache: new Map() };

function client() {
  g.__athena.client ??= new AthenaClient({ region: process.env.AWS_REGION });
  return g.__athena.client;
}

function cast(value, type) {
  if (value === undefined || value === null || value === "") return null;
  if (NUMERIC.has(type)) return Number(value);
  if (type === "boolean") return value === "true";
  return value;
}

async function runQuery(sql) {
  const { QueryExecutionId } = await client().send(
    new StartQueryExecutionCommand({
      QueryString: sql,
      WorkGroup: WORKGROUP,
      ...(OUTPUT_S3 && { ResultConfiguration: { OutputLocation: OUTPUT_S3 } }),
    })
  );

  for (;;) {
    const { QueryExecution } = await client().send(new GetQueryExecutionCommand({ QueryExecutionId }));
    const state = QueryExecution.Status.State;
    if (state === "SUCCEEDED") break;
    if (state === "FAILED" || state === "CANCELLED") {
      throw new Error(QueryExecution.Status.StateChangeReason || `Query ${state}`);
    }
    await sleep(500);
  }

  const rows = [];
  let columns = null;
  let NextToken;
  let first = true;
  do {
    const page = await client().send(new GetQueryResultsCommand({ QueryExecutionId, NextToken }));
    columns ??= page.ResultSet.ResultSetMetadata.ColumnInfo.map((c) => ({ name: c.Name, type: c.Type }));
    let data = page.ResultSet.Rows;
    if (first) {
      data = data.slice(1); // header row
      first = false;
    }
    for (const r of data) {
      const obj = {};
      r.Data.forEach((cell, i) => {
        obj[columns[i].name] = cast(cell.VarCharValue, columns[i].type);
      });
      rows.push(obj);
    }
    NextToken = page.NextToken;
  } while (NextToken);

  return rows;
}

const TTL_MS = 10 * 60 * 1000;

/** Returns { data, error, missing? }. Never throws, so pages can show the message. */
export async function getView(name) {
  if (!VIEWS.has(name)) return { data: null, error: `Unknown view: ${name}` };
  const hit = g.__athena.cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return { data: hit.rows, error: null };
  try {
    const rows = await runQuery(`SELECT * FROM "${DATA_SOURCE}"."${DATABASE}"."${name}"`);
    g.__athena.cache.set(name, { at: Date.now(), rows });
    return { data: rows, error: null };
  } catch (err) {
    const missing = /TABLE_NOT_FOUND|does not exist|not found/i.test(err.message);
    if (missing) {
      console.warn(`[athena:${name}] view not created yet`);
      return { data: null, error: `The gold view "${name}" does not exist yet. Run the pipeline steps in pipeline/README.md.`, missing: true };
    }
    const expired = /expired|security token|credentials|not authorized/i.test(err.message);
    // Expired keys are routine, so don't trigger the dev error overlay for them.
    (expired ? console.warn : console.error)(`[athena:${name}]`, err.message);
    return {
      data: null,
      error: expired
        ? "AWS credentials expired or missing. Paste fresh keys into .env and restart `npm run dev`."
        : err.message,
    };
  }
}
