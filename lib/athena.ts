import "server-only";
import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
} from "@aws-sdk/client-athena";
import { config } from "./config";
import { errorMessage, log } from "./log";
import type { Feed, Row } from "./types";

/** The only gold views the app may read. A name outside this list is rejected before any query runs. */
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One client, one result cache and one map of in-flight queries per server process (kept across dev hot reloads).
interface State {
  client: AthenaClient | null;
  cache: Map<string, { at: number; rows: Row[] }>;
  inflight: Map<string, Promise<Row[]>>;
  failures: Map<string, { until: number; feed: Feed }>;
}
const g = globalThis as typeof globalThis & { __athena?: State };
g.__athena ??= { client: null, cache: new Map(), inflight: new Map(), failures: new Map() };
g.__athena.inflight ??= new Map();
g.__athena.failures ??= new Map();
const state = g.__athena;

function client(): AthenaClient {
  // Netlify reserves the AWS_ACCESS_KEY_ID names, so a demo host can supply DASH_AWS_* instead.
  // When they are unset the SDK's default chain applies (profile, SSO keys, IAM role).
  const keyId = process.env.DASH_AWS_ACCESS_KEY_ID?.trim();
  const secret = process.env.DASH_AWS_SECRET_ACCESS_KEY?.trim();
  state.client ??= new AthenaClient({
    region: config().awsRegion,
    ...(keyId && secret && { credentials: { accessKeyId: keyId, secretAccessKey: secret } }),
  });
  return state.client;
}

function cast(value: string | undefined, type: string): unknown {
  if (value === undefined || value === null || value === "") return null;
  if (NUMERIC.has(type)) return Number(value);
  if (type === "boolean") return value === "true";
  return value;
}

/** Waits for a query with backoff (250 ms -> 2 s). Cancels it in Athena when the timeout is reached. */
async function waitFor(QueryExecutionId: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let delay = 250;
  for (;;) {
    const { QueryExecution } = await client().send(new GetQueryExecutionCommand({ QueryExecutionId }));
    const s = QueryExecution?.Status;
    if (s?.State === "SUCCEEDED") return;
    if (s?.State === "FAILED" || s?.State === "CANCELLED") throw new Error(s.StateChangeReason || `Query ${s.State}`);
    if (Date.now() > deadline) {
      await client().send(new StopQueryExecutionCommand({ QueryExecutionId })).catch(() => undefined);
      throw new Error(`Athena query timed out after ${Math.round(timeoutMs / 1000)} s`);
    }
    await sleep(delay);
    delay = Math.min(delay * 2, 2000);
  }
}

async function runQuery(sql: string, params: string[]): Promise<Row[]> {
  const { athena } = config();
  const started = Date.now();
  const { QueryExecutionId } = await client().send(
    new StartQueryExecutionCommand({
      QueryString: sql,
      ...(params.length && { ExecutionParameters: params }),
      WorkGroup: athena.workgroup,
      ...(athena.outputS3 && { ResultConfiguration: { OutputLocation: athena.outputS3 } }),
    }),
  );
  if (!QueryExecutionId) throw new Error("Athena did not return a query id");
  await waitFor(QueryExecutionId, athena.queryTimeoutMs);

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

  log.info("athena.query", { queryId: QueryExecutionId, rows: rows.length, ms: Date.now() - started });
  return rows;
}

/** User-facing message for an Athena failure; the full error goes to the server log. */
function toFeedError(name: string, e: unknown): Feed {
  const message = errorMessage(e);
  if (/TABLE_NOT_FOUND|does not exist|not found/i.test(message)) {
    log.warn("athena.view_missing", { view: name });
    return { data: null, error: `The gold view "${name}" does not exist yet. Run the pipeline steps in pipeline/README.md.`, missing: true };
  }
  if (/expired|security token|credentials|not authorized|AccessDenied/i.test(message)) {
    log.warn("athena.auth_failed", { view: name, message });
    return { data: null, error: "The data service could not authenticate with AWS. Check the server's AWS credentials." };
  }
  log.error("athena.query_failed", { view: name, message });
  return { data: null, error: "The data service is unavailable right now. Try again in a minute." };
}

/**
 * Reads a gold view. Never throws, so pages can show the message.
 * Optional `filter`, e.g. { construction: "construction1" }, adds WHERE col = ? for each key.
 * Results are cached (ATHENA_CACHE_TTL_MS) and concurrent requests for the same view share one Athena query.
 */
export async function getView(name: ViewName, filter: Filter = {}): Promise<Feed> {
  if (!VIEWS.has(name)) return { data: null, error: `Unknown view: ${name}` };
  const keys = Object.keys(filter).sort() as (keyof Filter)[];
  const bad = keys.find((k) => !FILTER_COLUMNS.has(k) || typeof filter[k] !== "string" || filter[k]!.length > 128);
  if (bad) return { data: null, error: `Invalid filter on ${name}: ${bad}` };

  let athena;
  try {
    athena = config().athena;
  } catch (e) {
    log.error("config.invalid", { message: errorMessage(e) });
    return { data: null, error: "The server is not configured. See .env.example." };
  }

  const cacheKey = keys.length ? `${name}?${keys.map((k) => `${k}=${filter[k]}`).join("&")}` : name;

  /** Starts (or joins) the one Athena query for this key and stores the result in the cache when it succeeds. */
  const refresh = (): Promise<Row[]> => {
    let pending = state.inflight.get(cacheKey);
    if (!pending) {
      const where = keys.length ? ` WHERE ${keys.map((k) => `"${k}" = ?`).join(" AND ")}` : "";
      const params = keys.map((k) => `'${filter[k]!.replaceAll("'", "''")}'`);
      const sql = `SELECT * FROM "${athena.dataSource}"."${athena.database}"."${name}"${where}`;
      pending = runQuery(sql, params)
        .then((rows) => {
          state.cache.set(cacheKey, { at: Date.now(), rows });
          return rows;
        })
        .finally(() => state.inflight.delete(cacheKey));
      state.inflight.set(cacheKey, pending);
    }
    return pending;
  };

  // Recent failures are remembered too. Otherwise a missing optional view (e.g. con_4d_progress_history)
  // costs a full Athena round trip on every request that touches it.
  const failed = state.failures.get(cacheKey);
  if (failed && Date.now() < failed.until) return failed.feed;

  const hit = state.cache.get(cacheKey);
  const ageMs = hit ? Date.now() - hit.at : 0;
  // Allow one extra TTL for background refresh, then require a successful read.
  if (hit && ageMs < 2 * athena.cacheTtlMs) {
    if (ageMs >= athena.cacheTtlMs && !state.inflight.has(cacheKey)) {
      refresh().catch((e) => log.warn("athena.refresh_failed", { view: name, message: errorMessage(e) }));
    }
    return { data: hit.rows, error: null };
  }

  try {
    const rows = await refresh();
    state.failures.delete(cacheKey);
    return { data: rows, error: null };
  } catch (e) {
    const feed = toFeedError(name, e);
    // A missing view stays missing until the pipeline runs: remember it for the cache TTL. Other errors: 30 s.
    state.failures.set(cacheKey, { until: Date.now() + (feed.missing ? athena.cacheTtlMs : 30_000), feed });
    return feed;
  }
}

/** Loads views into the cache ahead of the first request. Never throws. */
export async function prewarm(views: readonly ViewName[]): Promise<void> {
  await Promise.all(views.map((v) => getView(v)));
}
