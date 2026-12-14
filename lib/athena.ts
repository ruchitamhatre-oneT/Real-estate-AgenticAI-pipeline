import "server-only";
import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
} from "@aws-sdk/client-athena";
import type { Feed, Row } from "./types";

const DATA_SOURCE = process.env.ATHENA_DATA_SOURCE || "s3tablescatalog/re-lakehouse-ot";
const DATABASE = process.env.ATHENA_DATABASE || "gold";
const WORKGROUP = process.env.ATHENA_WORKGROUP || "primary";
const OUTPUT_S3 = process.env.ATHENA_OUTPUT_S3 || undefined;

/** The only gold views the app may read. */
const VIEW_NAMES = [
  "con_project_scorecard",
  "con_hse_quality",
  "re_inventory_summary",
  "re_sales_funnel",
  "re_sales_monthly",
  "re_installments",
  "re_collections_monthly",
  "re_possessions",
  "re_customer_service_summary",
  "con_4d_progress_kpi",
  "con_4d_task_status",
  "con_4d_task_status_daily",
  "con_4d_level_progress",
  "con_4d_element_status",
  "con_4d_progress_history",
  "fin_cash_position_monthly",
  "fin_debt_facilities",
  "fin_capex_monthly",
  "fin_valuation_kpi",
  "fin_acquisitions",
  "corp_fy_targets",
  "corp_strategic_initiatives",
  "corp_market_expansion",
] as const;
export type ViewName = (typeof VIEW_NAMES)[number];
const VIEWS = new Set<string>(VIEW_NAMES);

/** Columns a caller may filter on. Values are passed as Athena execution parameters, never spliced into SQL. */
type Filter = Partial<Record<"construction", string>>;
const FILTER_COLUMNS = new Set(["construction"]);

const NUMERIC = new Set(["decimal", "double", "float", "integer", "int", "bigint", "smallint", "tinyint"]);
const TTL_MS = 10 * 60 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Keep one client and one cache across hot reloads in dev.
const g = globalThis as typeof globalThis & {
  __athena?: { client: AthenaClient | null; cache: Map<string, { at: number; rows: Row[] }> };
};
g.__athena ??= { client: null, cache: new Map() };
const state = g.__athena;

function client(): AthenaClient {
  state.client ??= new AthenaClient({ region: process.env.AWS_REGION });
  return state.client;
}

function cast(value: string | undefined, type: string): unknown {
  if (value === undefined || value === null || value === "") return null;
  if (NUMERIC.has(type)) return Number(value);
  if (type === "boolean") return value === "true";
  return value;
}

async function runQuery(sql: string, params: string[]): Promise<Row[]> {
  const { QueryExecutionId } = await client().send(
    new StartQueryExecutionCommand({
      QueryString: sql,
      ...(params.length && { ExecutionParameters: params }),
      WorkGroup: WORKGROUP,
      ...(OUTPUT_S3 && { ResultConfiguration: { OutputLocation: OUTPUT_S3 } }),
    }),
  );

  for (;;) {
    const { QueryExecution } = await client().send(new GetQueryExecutionCommand({ QueryExecutionId }));
    const s = QueryExecution?.Status;
    if (s?.State === "SUCCEEDED") break;
    if (s?.State === "FAILED" || s?.State === "CANCELLED") throw new Error(s.StateChangeReason || `Query ${s.State}`);
    await sleep(500);
  }

  const rows: Row[] = [];
  let columns: { name: string; type: string }[] | null = null;
  let NextToken: string | undefined;
  let first = true;
  do {
    const page = await client().send(new GetQueryResultsCommand({ QueryExecutionId, NextToken }));
    columns ??= (page.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []).map((c) => ({ name: c.Name ?? "", type: c.Type ?? "" }));
    let data = page.ResultSet?.Rows ?? [];
    if (first) {
      data = data.slice(1); // header row
      first = false;
    }
    for (const r of data) {
      const obj: Row = {};
      (r.Data ?? []).forEach((cell, i) => {
        obj[columns![i].name] = cast(cell.VarCharValue, columns![i].type);
      });
      rows.push(obj);
    }
    NextToken = page.NextToken;
  } while (NextToken);

  return rows;
}

/**
 * Reads a gold view. Never throws, so pages can show the message.
 * Optional `filter`, e.g. { construction: "P01" }, adds WHERE col = ? for each key.
 */
export async function getView(name: ViewName, filter: Filter = {}): Promise<Feed> {
  if (!VIEWS.has(name)) return { data: null, error: `Unknown view: ${name}` };
  const keys = Object.keys(filter).sort() as (keyof Filter)[];
  const bad = keys.find((k) => !FILTER_COLUMNS.has(k) || typeof filter[k] !== "string");
  if (bad) return { data: null, error: `Invalid filter on ${name}: ${bad}` };

  const cacheKey = keys.length ? `${name}?${keys.map((k) => `${k}=${filter[k]}`).join("&")}` : name;
  const hit = state.cache.get(cacheKey);
  if (hit && Date.now() - hit.at < TTL_MS) return { data: hit.rows, error: null };
  try {
    const where = keys.length ? ` WHERE ${keys.map((k) => `"${k}" = ?`).join(" AND ")}` : "";
    const params = keys.map((k) => `'${filter[k]!.replaceAll("'", "''")}'`);
    const rows = await runQuery(`SELECT * FROM "${DATA_SOURCE}"."${DATABASE}"."${name}"${where}`, params);
    state.cache.set(cacheKey, { at: Date.now(), rows });
    return { data: rows, error: null };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (/TABLE_NOT_FOUND|does not exist|not found/i.test(message)) {
      console.warn(`[athena:${name}] view not created yet`);
      return { data: null, error: `The gold view "${name}" does not exist yet. Run the pipeline steps in pipeline/README.md.`, missing: true };
    }
    const expired = /expired|security token|credentials|not authorized/i.test(message);
    // Expired keys are routine, so don't trigger the dev error overlay for them.
    (expired ? console.warn : console.error)(`[athena:${name}]`, message);
    return {
      data: null,
      error: expired ? "AWS credentials expired or missing. Paste fresh keys into .env and restart `npm run dev`." : message,
    };
  }
}
