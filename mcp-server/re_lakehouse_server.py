"""
Real-estate lakehouse MCP server (FastMCP, Python)

Lets an AI assistant answer English questions about the real-estate + construction lakehouse. The AI never touches S3.
Every call runs AS re-ai-agent-role, so Lake Formation decides what it can see:
    * gold.*                          -> allowed
    * silver.*, bronze.*, PII columns -> blocked by Lake Formation
Every query goes through Athena -> audit trail in Athena history + CloudTrail + one JSON log line per call.

Tools:
    search_catalog(keyword)          -> views the agent is ALLOWED to see + what they mean
    describe_table(database, table)  -> columns + types
    query_iceberg_table(sql)         -> run ONE read-only SELECT in Athena (max 100 rows)

Runs two ways (same code):
    laptop : stdio, AWS profile from AWS_PROFILE (assumes re-ai-agent-role)
    Lambda : streamable HTTP on port 8080 behind the Lambda Web Adapter; the function's role = re-ai-agent-role

Configuration: environment variables only (see README.md). Nothing account-specific is hard-coded; a missing
required variable stops the server at start-up instead of silently querying the wrong account.
"""
import base64
import json
import os
import re
import time
from urllib.parse import urlencode, urlsplit

import boto3
from mcp.server.fastmcp import FastMCP


# ---------------------------------------------------------------- logging
def log(event: str, **fields) -> None:
    """One JSON object per line (CloudWatch Logs Insights can filter on the fields). Never log tokens."""
    print(json.dumps({"event": event, **fields}, default=str), flush=True)


# ---------------------------------------------------------------- settings
def env(name: str, default: str | None = None, *, required: bool = False) -> str | None:
    value = os.environ.get(name, "").strip() or default
    if required and not value:
        raise RuntimeError(f"Missing environment variable {name} (see mcp-server/README.md)")
    return value


ON_LAMBDA = bool(os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))
PROFILE = None if ON_LAMBDA else env("AWS_PROFILE")
HTTP_MODE = ON_LAMBDA or env("MCP_TRANSPORT") == "http"
HTTP_SETTINGS = dict(
    host="0.0.0.0",
    port=int(env("PORT", "8080")),
    stateless_http=True,  # every request stands alone (fits Lambda)
    json_response=True,
) if HTTP_MODE else {}

REGION = env("AWS_REGION", required=True)
ACCOUNT = env("LAKEHOUSE_ACCOUNT", required=True)
TABLE_BUCKET = env("TABLE_BUCKET", required=True)
ATHENA_CATALOG = f"s3tablescatalog/{TABLE_BUCKET}"
GLUE_CATALOG_ID = f"{ACCOUNT}:{ATHENA_CATALOG}"
WORKGROUP = env("ATHENA_WORKGROUP", required=True)
RESULTS = f"s3://{env('RAW_BUCKET', required=True)}/athena-results/mcp/"
MAX_ROWS = 100
MAX_SQL_CHARS = 20_000
# Must stay below the API Gateway integration timeout (30 s) and the Lambda timeout.
QUERY_TIMEOUT_S = int(env("QUERY_TIMEOUT_S", "25"))

# ---------------------------------------------------------------- sign-in (HTTP mode only)
# When COGNITO_POOL_ID is set, every /mcp request needs a Cognito access token:
#   authentication = valid token from our user pool, issued to one of our app clients
#   authorization  = user is in the Cognito group ALLOWED_GROUP (default gold-readers)
# Lake Formation still limits the role to gold.
PUBLIC_URL = (env("PUBLIC_URL", "") or "").rstrip("/")  # https://<id>.lambda-url.<region>.on.aws or the API URL
COGNITO_POOL_ID = env("COGNITO_POOL_ID")
COGNITO_CLIENT_ID = env("COGNITO_CLIENT_ID")  # claude.ai (own client + secret)
PUBLIC_CLIENT_ID = env("PUBLIC_CLIENT_ID")  # Kiro, ChatGPT, others (self-register, PKCE)
COGNITO_DOMAIN = env("COGNITO_DOMAIN")  # https://<prefix>.auth.<region>.amazoncognito.com
ALLOWED_GROUP = env("ALLOWED_GROUP", "gold-readers")
AUTH_ON = HTTP_MODE and bool(COGNITO_POOL_ID and PUBLIC_URL)

if ON_LAMBDA and not AUTH_ON:
    # Never expose the data on a public URL without sign-in.
    raise RuntimeError("On Lambda, COGNITO_POOL_ID and PUBLIC_URL are required (sign-in must be on)")
if AUTH_ON:
    for _name in ("COGNITO_CLIENT_ID", "COGNITO_DOMAIN"):
        env(_name, required=True)

# Where the OAuth callback may send the user back to. Exact host match (no prefix match: "http://localhost.evil.com"
# or "http://localhost@evil.com" must be rejected). Extend with ALLOWED_REDIRECT_HOSTS="host1,host2".
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
ALLOWED_HTTPS_HOSTS = {"claude.ai", "claude.com", "chatgpt.com", "chat.openai.com"} | {
    h.strip().lower() for h in (env("ALLOWED_REDIRECT_HOSTS", "") or "").split(",") if h.strip()
}
ALLOWED_APP_SCHEMES = {"kiro", "vscode", "cursor"}


def _allowed_redirect(uri: str) -> bool:
    """True only for loopback http, an allow-listed https host, or a known desktop-app scheme."""
    if not isinstance(uri, str) or len(uri) > 2048:
        return False
    try:
        u = urlsplit(uri)
        host = (u.hostname or "").lower()
    except ValueError:
        return False
    if u.scheme == "http":
        return host in LOOPBACK_HOSTS
    if u.scheme == "https":
        return host in ALLOWED_HTTPS_HOSTS and u.username is None and u.password is None
    return u.scheme in ALLOWED_APP_SCHEMES


AUTH_SETTINGS = {}
if AUTH_ON:
    import jwt
    from pydantic import AnyHttpUrl
    from mcp.server.auth.provider import AccessToken
    from mcp.server.auth.settings import AuthSettings
    from mcp.server.auth.middleware.auth_context import get_access_token
    from starlette.responses import JSONResponse

    COGNITO_ISSUER = f"https://cognito-idp.{REGION}.amazonaws.com/{COGNITO_POOL_ID}"
    ISSUER_URL = str(AnyHttpUrl(PUBLIC_URL))  # the exact form FastMCP advertises
    ACCEPTED_CLIENTS = {c for c in (COGNITO_CLIENT_ID, PUBLIC_CLIENT_ID) if c}

    class CognitoVerifier:
        """Checks the Cognito access token on every request."""

        def __init__(self):
            self.jwks = jwt.PyJWKClient(f"{COGNITO_ISSUER}/.well-known/jwks.json", cache_keys=True, lifespan=3600)

        async def verify_token(self, token: str):
            try:
                key = self.jwks.get_signing_key_from_jwt(token).key
                c = jwt.decode(token, key, algorithms=["RS256"], issuer=COGNITO_ISSUER, leeway=30,
                               options={"verify_aud": False, "require": ["exp", "iss", "sub", "client_id"]})
            except Exception as e:  # noqa: BLE001 - every failure is a rejection
                log("auth", result="rejected", reason=type(e).__name__)
                return None
            user = c.get("username", c["sub"])
            if c.get("token_use") != "access" or c.get("client_id") not in ACCEPTED_CLIENTS:
                log("auth", result="rejected", user=user, reason="wrong client or token type")
                return None
            if ALLOWED_GROUP not in c.get("cognito:groups", []):
                log("auth", result="denied", user=user, reason=f"not in {ALLOWED_GROUP}")
                return None
            return AccessToken(token=token, client_id=c["client_id"], scopes=c.get("scope", "").split(),
                               expires_at=c["exp"], subject=c["sub"], claims=c)

    AUTH_SETTINGS = dict(
        token_verifier=CognitoVerifier(),
        auth=AuthSettings(issuer_url=PUBLIC_URL, resource_server_url=f"{PUBLIC_URL}/mcp",
                          validate_token_resource=False),
    )


def caller() -> str:
    """Signed-in user name for the audit log ('local' on the laptop)."""
    if not AUTH_ON:
        return "local"
    t = get_access_token()
    return (t.claims or {}).get("username", t.subject) if t else "unknown"


session = boto3.Session(profile_name=PROFILE, region_name=REGION) if PROFILE else boto3.Session(region_name=REGION)
athena = session.client("athena")
glue = session.client("glue")

# Business meaning of each Gold view (the views themselves carry no description).
VIEW_DOCS = {
    "con_project_scorecard": "One row per construction project: planned vs actual progress %, "
        "earned value, actual cost, SPI, CPI, budget variance and used %, delay_days, "
        "health_status (On Track / At Risk / Delayed). Dashboard: Construction & Projects.",
    "con_scurve_monthly": "Monthly cumulative planned vs actual progress % per construction "
        "project (S-curve). Dashboard: Construction & Projects.",
    "con_cost_monthly": "Actual cost (SAR) per construction project, month and cost category, "
        "with the project budget. Dashboard: Construction & Projects.",
    "con_milestones": "One row per construction milestone: planned / forecast / actual dates, "
        "status, on_time_flag, is_due, delay_days. On-time % = SUM(on_time_flag)/SUM(is_due).",
    "re_inventory_summary": "Units per real-estate project and unit type: total, sold, available, "
        "blocked, area, GDV (gross development value) and sold value in SAR. Dashboard: Portfolio Overview.",
    "re_sales_monthly": "Bookings per real-estate project and month: bookings, cancellations, "
        "units sold, booking value SAR (active only), cancelled value, area sold, avg discount %. Dashboard: Pre-Sales.",
    "re_sales_funnel": "Lead funnel per project, lead month, source and agent: leads -> qualified "
        "-> site_visit -> negotiation -> booked, plus lost. Conversion = booked / leads. Dashboard: Pre-Sales.",
    "re_installments": "One row per payment installment of an active booking: due amount, "
        "collected, outstanding, days_past_due, ageing_bucket (Not due/Paid/1-30/31-60/61-90/90+), "
        "days_to_collect. Collection efficiency = collected / due where is_due. Dashboard: Post-Sales.",
    "re_possessions": "One row per unit handover: planned / forecast / actual possession dates, "
        "status, days_to_possession, possession_window (Handed Over/Overdue/0-90/91-180/180+). Dashboard: Post-Sales.",
    "re_collections_monthly": "Money collected (SAR) per real-estate project, receipt month and "
        "payment mode. Dashboard: Post-Sales (booking vs collection trend).",
    "con_delay_drivers": "One row per construction activity: planned vs actual %, progress_gap_pts, "
        "project_pts_lost (weighted slip), start/finish delay days, delay_status "
        "(On time/Finished late/Overdue/Behind/On track/Not started), approved change-order days.",
    "con_vendor_scorecard": "One row per vendor: purchase orders, on_time_pct for deliveries, "
        "average days late, pending POs, PO value and spend SAR, delivery_grade A/B/C.",
    "re_cancellation_drivers": "Bookings and cancellations per project, booking month, unit type, "
        "financing, payment plan, discount band and agent type, with cancelled value, days to "
        "cancel and rejected home loans. Cancellation rate = SUM(cancellations)/SUM(bookings).",
    "re_absorption_monthly": "Units sold (active bookings) per project and month vs total units "
        "(absorption_pct_of_stock), area sold, sales value, achieved rate SAR per sqm.",
    "con_hse_quality": "One row per construction project: manhours, incidents, lost-time injuries, "
        "LTIFR (per million hrs), TRIR (per 200k hrs), inspections, first_pass_pct, rework cost, "
        "handover snags (total, open, avg days open).",
    "re_channel_roi": "Per project, lead source and lead month: leads, bookings, conversion %, "
        "booking value, marketing spend, sales commission, channel cost, cost per lead / booking, "
        "cost % of sales. Ratios over periods = SUM(cost)/SUM(bookings).",
    "re_price_vs_market": "Per project and quarter: city market rate per sqm (same segment) vs "
        "our list rate and achieved booking rate, premium % vs market, market sold and unsold units.",
    "re_demand_to_receipt": "One row per construction-linked demand letter: milestone and the date it "
        "was achieved, demand date, amount, collected, outstanding, days from demand to receipt, ageing_bucket.",
    "fin_project_cashflow": "Per real-estate project and month: customer collections, escrow "
        "deposits / withdrawals / net, construction cost, net cash, construction progress %.",
    "re_loan_pipeline": "One row per home loan: bank, status (Applied/Sanctioned/Disbursing/Rejected), "
        "days to sanction, sanctioned, disbursed, undisbursed SAR, loan-to-value %.",
    "cmp_rera_compliance": "One row per project: regulator registration no., validity and "
        "days_to_expiry, extensions, escrow %, next progress report due, approvals, compliance_status.",
    "re_land_bank": "One row per land parcel: city, district, land area, FAR, buildable area, "
        "outright vs JDA, acquisition cost, title status, SPV, linked project, GDV, land cost per saleable sqm.",
    # ---- 4D BIM (one building model, construction = 'construction1', also loaded as project P16)
    "con_4d_progress_kpi": "4D model KPIs per day: actual vs planned %, task counts by status, planned value, "
        "earned value, actual cost, SPI, CPI. Rows with is_past = false are projections (no further progress).",
    "con_4d_task_status": "4D schedule tasks as of the latest snapshot: status, % complete, planned %, "
        "days overdue / stalled / finish variance, last remark, needs_attention.",
    "con_4d_task_status_daily": "Status and % of every 4D task on every day (time-slider data). Filter is_past.",
    "con_4d_level_progress": "4D model elements per floor (level) and status per day.",
    "con_4d_element_status": "One row per 3D element (IFC GlobalId): class, floor, linked task codes, status.",
    # ---- Executive (SAMPLE DATA: data_origin = 'dummy' until real feeds exist)
    "fin_cash_position_monthly": "Monthly cash: closing cash, minimum required, headroom, debt, net debt, "
        "cash cover months. Sample data.",
    "fin_debt_facilities": "Debt facilities: limit, drawn, utilisation %, rate, maturity. Sample data.",
    "fin_capex_monthly": "Capex budget vs actual per month and category. Sample data.",
    "fin_valuation_kpi": "Enterprise value, equity value, net debt / EBITDA, ROIC vs WACC per month. Sample data.",
    "fin_acquisitions": "Acquisitions: price, IRR at close vs current, performance. Sample data.",
    "corp_fy_targets": "FY KPI targets vs YTD actual and outlook, status. Sample data.",
    "corp_strategic_initiatives": "Strategic initiatives: % done vs time elapsed, budget used. Sample data.",
    "corp_market_expansion": "Market expansion by city: status, priority, planned GDV, capex. Sample data.",
    "re_customer_service_summary": "Service tickets per project: total, open, average CSAT, resolution days. Sample data.",
}

mcp = FastMCP(
    "re-lakehouse",
    instructions=(
        "You answer questions about a Saudi real-estate developer and its construction "
        "projects. Data = Apache Iceberg views on Amazon S3 Tables, queried with Amazon "
        "Athena (Trino SQL). Money is in SAR.\n"
        "Workflow: 1) search_catalog to find views, 2) describe_table for columns, "
        "3) query_iceberg_table with ONE SELECT.\n"
        f"You can read the gold layer only ({len(VIEW_DOCS)} documented views): "
        + ", ".join(f"gold.{v}" for v in VIEW_DOCS) + ".\n"
        "Write names as gold.<view>. Real-estate projects use re_project_id (RE01..RE06); "
        "construction projects use project_id (P01..P16); re_inventory_summary.construction_project_id "
        "links the two. Data is as of 31 Oct 2026 (P16 / 4D model: 18 Nov 2026) - do not use current_date. "
        "Views marked 'Sample data' (data_origin = 'dummy') are generated placeholders: say so in answers. "
        "Ignore columns starting with __ivm_ (internal). Use SUM over rows for totals; "
        "compute ratios as SUM(a)/SUM(b), never AVG of ratios. "
        "If access is denied (silver, bronze, customer names), say the data is restricted "
        "by governance - do not guess values."
    ),
    **HTTP_SETTINGS,
    **AUTH_SETTINGS,
)

if AUTH_ON:
    import httpx
    from starlette.responses import RedirectResponse, Response

    CALLBACK_URL = f"{PUBLIC_URL}/oauth/callback"

    def _error(status: int, error: str, description: str = "") -> "JSONResponse":
        return JSONResponse({"error": error, **({"error_description": description} if description else {})}, status)

    # claude.ai reads this to find the login page. It points at Cognito's hosted
    # login and says PKCE (S256) is supported, which Cognito's own metadata omits.
    async def _as_metadata(_request):
        return JSONResponse({
            "issuer": ISSUER_URL,
            "authorization_endpoint": f"{PUBLIC_URL}/oauth/authorize",
            "token_endpoint": f"{PUBLIC_URL}/oauth/token",
            "revocation_endpoint": f"{COGNITO_DOMAIN}/oauth2/revoke",
            "jwks_uri": f"{COGNITO_ISSUER}/.well-known/jwks.json",
            "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code", "refresh_token"],
            "code_challenge_methods_supported": ["S256"],
            "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "none"],
            **({"registration_endpoint": f"{PUBLIC_URL}/oauth/register"} if PUBLIC_CLIENT_ID else {}),
            "scopes_supported": ["openid", "email", "profile"],
        })

    for _path in ("/.well-known/oauth-authorization-server", "/.well-known/openid-configuration",
                  "/.well-known/oauth-authorization-server/mcp", "/.well-known/openid-configuration/mcp"):
        mcp.custom_route(_path, methods=["GET"])(_as_metadata)

    # Thin pass-through to Cognito's login and token endpoints. Drops the RFC 8707 "resource" parameter
    # (Cognito refuses resources it does not know) and logs Cognito's answer, so failed sign-ins show up in CloudWatch.
    async def _authorize(request):
        q = {k: v for k, v in request.query_params.items() if k != "resource"}
        if q.get("client_id") not in ACCEPTED_CLIENTS:
            return _error(400, "invalid_client")
        if PUBLIC_CLIENT_ID and q.get("client_id") == PUBLIC_CLIENT_ID:
            # Cognito only knows our own callback; remember where the app wants the code.
            if not _allowed_redirect(q.get("redirect_uri", "")):
                return _error(400, "invalid_request", "redirect_uri not allowed")
            if q.get("code_challenge_method") != "S256" or not q.get("code_challenge"):
                return _error(400, "invalid_request", "PKCE (S256) is required")
            q["state"] = base64.urlsafe_b64encode(json.dumps({"r": q["redirect_uri"], "s": q.get("state")}).encode()).decode()
            q["redirect_uri"] = CALLBACK_URL
        log("oauth", step="authorize", client_id=q.get("client_id"), scope=q.get("scope"))
        return RedirectResponse(f"{COGNITO_DOMAIN}/oauth2/authorize?{urlencode(q)}", status_code=302)

    async def _token(request):
        form = {k: v for k, v in (await request.form()).items() if k != "resource"}
        if PUBLIC_CLIENT_ID and form.get("client_id") == PUBLIC_CLIENT_ID and "redirect_uri" in form:
            form["redirect_uri"] = CALLBACK_URL  # must match what Cognito saw
        headers = {"content-type": "application/x-www-form-urlencoded"}
        if request.headers.get("authorization"):
            headers["authorization"] = request.headers["authorization"]
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                r = await client.post(f"{COGNITO_DOMAIN}/oauth2/token", data=form, headers=headers)
        except httpx.HTTPError as e:
            log("oauth", step="token", status=502, error=type(e).__name__)
            return _error(502, "temporarily_unavailable")
        log("oauth", step="token", grant_type=form.get("grant_type"), status=r.status_code,
            client_auth="basic" if "authorization" in headers else ("post" if "client_secret" in form else "none"),
            error=r.json().get("error") if r.status_code != 200 and r.headers.get("content-type", "").startswith("application/json") else None)
        return Response(r.content, status_code=r.status_code,
                        media_type=r.headers.get("content-type", "application/json"),
                        headers={"Cache-Control": "no-store"})

    # ---- self-registration (RFC 7591) for apps that cannot take a client ID/secret.
    # Every app gets the same public Cognito client (PKCE, no secret). Access still
    # needs a Cognito login in ALLOWED_GROUP, so registering alone grants nothing.
    async def _register(request):
        try:
            body = await request.json()
        except ValueError:
            return _error(400, "invalid_client_metadata", "body must be JSON")
        uris = body.get("redirect_uris") if isinstance(body, dict) else None
        if not isinstance(uris, list) or not 1 <= len(uris) <= 10:
            return _error(400, "invalid_redirect_uri", "1 to 10 redirect_uris required")
        bad = [u for u in uris if not _allowed_redirect(u)]
        log("oauth", step="register", client_name=str(body.get("client_name"))[:100], redirect_uris=uris, rejected=bad)
        if bad:
            return _error(400, "invalid_redirect_uri", f"not allowed: {bad}")
        return JSONResponse({
            "client_id": PUBLIC_CLIENT_ID, "client_id_issued_at": int(time.time()),
            "client_name": body.get("client_name"), "redirect_uris": uris,
            "grant_types": ["authorization_code", "refresh_token"], "response_types": ["code"],
            "token_endpoint_auth_method": "none", "scope": "openid email profile",
        }, status_code=201)

    async def _callback(request):
        p = dict(request.query_params)
        try:
            st = json.loads(base64.urlsafe_b64decode(p.get("state", "")))
            target = st["r"]
        except (ValueError, KeyError, TypeError):
            return _error(400, "invalid_state")
        if not _allowed_redirect(target):
            return _error(400, "invalid_state")
        out = {k: v for k, v in p.items() if k in ("code", "error", "error_description")}
        if st.get("s") is not None:
            out["state"] = st["s"]
        sep = "&" if "?" in target else "?"
        return RedirectResponse(f"{target}{sep}{urlencode(out)}", status_code=302)

    if PUBLIC_CLIENT_ID:
        mcp.custom_route("/oauth/register", methods=["POST"])(_register)
        mcp.custom_route("/oauth/callback", methods=["GET"])(_callback)
    mcp.custom_route("/oauth/authorize", methods=["GET"])(_authorize)
    mcp.custom_route("/oauth/token", methods=["POST"])(_token)

    # Lambda Function URLs rename the WWW-Authenticate header, so clients may not get the
    # resource_metadata link from a 401. Serve the resource metadata at the root too (the spec's fallback location).
    async def _pr_metadata(_request):
        return JSONResponse({"resource": f"{PUBLIC_URL}/mcp", "authorization_servers": [ISSUER_URL],
                             "bearer_methods_supported": ["header"]})

    mcp.custom_route("/.well-known/oauth-protected-resource", methods=["GET"])(_pr_metadata)


# ---------------------------------------------------------------- helpers
def _visible_tables():
    """Tables the CALLER may see. Lake Formation filters the Glue results, so re-ai-agent-role only sees gold."""
    out = []
    for page in glue.get_paginator("get_databases").paginate(CatalogId=GLUE_CATALOG_ID):
        for db in page["DatabaseList"]:
            try:
                for tpage in glue.get_paginator("get_tables").paginate(CatalogId=GLUE_CATALOG_ID, DatabaseName=db["Name"]):
                    for t in tpage["TableList"]:
                        out.append({"database": db["Name"], "table": t["Name"], "type": t.get("TableType", ""),
                                    "description": VIEW_DOCS.get(t["Name"], t.get("Description", ""))})
            except glue.exceptions.AccessDeniedException:
                continue
    return out


READ_ONLY = re.compile(r"^\s*(select|with|show|describe)\b", re.IGNORECASE)
IDENTIFIER = re.compile(r"^[A-Za-z0-9_]{1,128}$")


def _check_read_only(sql: str) -> str:
    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("Empty query.")
    if len(sql) > MAX_SQL_CHARS:
        raise ValueError(f"Query is longer than {MAX_SQL_CHARS} characters.")
    sql = re.sub(r"--[^\n]*", "", sql)  # drop line comments
    sql = re.sub(r"/\*.*?\*/", "", sql, flags=re.S)  # drop block comments
    sql = sql.strip().rstrip(";").strip()
    if ";" in sql:
        raise ValueError("Only ONE statement is allowed.")
    if not READ_ONLY.match(sql):
        raise ValueError("Only read-only SELECT / WITH / SHOW / DESCRIBE queries are allowed.")
    return sql


# ---------------------------------------------------------------- tools
@mcp.tool()
def search_catalog(keyword: str = "") -> dict:
    """Find data views by keyword (e.g. 'collections', 'funnel', 'budget', 'units').
    Returns only views Lake Formation lets you query, with their business meaning."""
    k = keyword.lower().strip()[:100]
    tables = [t for t in _visible_tables() if not k or k in f"{t['database']} {t['table']} {t['description']}".lower()]
    log("tool", tool="search_catalog", user=caller(), keyword=k, results=len(tables))
    return {"source": "AWS Glue Data Catalog (filtered by Lake Formation)", "assets": tables}


@mcp.tool()
def describe_table(database: str, table: str) -> dict:
    """Columns and types of one view, e.g. describe_table('gold', 're_sales_funnel')."""
    if not (IDENTIFIER.match(database or "") and IDENTIFIER.match(table or "")):
        return {"error": "database and table must be plain names, e.g. describe_table('gold', 're_sales_funnel')"}
    log("tool", tool="describe_table", user=caller(), database=database, table=table)
    try:
        t = glue.get_table(CatalogId=GLUE_CATALOG_ID, DatabaseName=database, Name=table)["Table"]
    except glue.exceptions.EntityNotFoundException:
        return {"error": f"{database}.{table} does not exist. Use search_catalog to list views."}
    except glue.exceptions.AccessDeniedException:
        return {"error": f"Access to {database}.{table} is restricted by governance."}
    sd = t.get("StorageDescriptor", {})
    cols = [{"name": c["Name"], "type": c["Type"]}
            for c in sd.get("Columns", []) + t.get("PartitionKeys", []) if not c["Name"].startswith("__ivm_")]
    return {"database": database, "table": table, "type": t.get("TableType", ""),
            "description": VIEW_DOCS.get(table, ""), "columns": cols}


@mcp.tool()
def query_iceberg_table(sql: str) -> dict:
    """Run ONE read-only SQL query (Athena / Trino syntax), e.g.
    SELECT re_project_id, SUM(booked) * 1.0 / SUM(leads) AS conversion
    FROM gold.re_sales_funnel GROUP BY re_project_id ORDER BY conversion DESC.
    Returns at most 100 rows. Lake Formation blocks anything outside gold."""
    try:
        sql = _check_read_only(sql)
    except ValueError as e:
        return {"error": str(e)}
    user = caller()
    started = time.time()
    try:
        qid = athena.start_query_execution(
            QueryString=sql,
            QueryExecutionContext={"Catalog": ATHENA_CATALOG, "Database": "gold"},
            WorkGroup=WORKGROUP,
            ResultConfiguration={"OutputLocation": RESULTS},
        )["QueryExecutionId"]
    except athena.exceptions.InvalidRequestException as e:
        return {"error": str(e)[:500]}
    log("tool", tool="query_iceberg_table", user=user, query_id=qid, sql_chars=len(sql))

    deadline = started + QUERY_TIMEOUT_S
    delay = 0.25
    while True:
        q = athena.get_query_execution(QueryExecutionId=qid)["QueryExecution"]
        state = q["Status"]["State"]
        if state in ("SUCCEEDED", "FAILED", "CANCELLED"):
            break
        if time.time() > deadline:
            athena.stop_query_execution(QueryExecutionId=qid)
            log("query", user=user, query_id=qid, state="TIMEOUT")
            return {"error": f"Query timed out after {QUERY_TIMEOUT_S}s. Aggregate more or filter.", "query_id": qid}
        time.sleep(delay)
        delay = min(delay * 2, 2.0)

    scanned = q.get("Statistics", {}).get("DataScannedInBytes")
    log("query", user=user, query_id=qid, state=state, scanned_bytes=scanned, ms=int((time.time() - started) * 1000))
    if state != "SUCCEEDED":
        return {"error": q["Status"].get("StateChangeReason", state)[:500], "query_id": qid}

    page = athena.get_query_results(QueryExecutionId=qid, MaxResults=MAX_ROWS + 1)
    rows = page["ResultSet"]["Rows"]
    header = [c.get("VarCharValue") for c in rows[0]["Data"]] if rows else []
    data = [dict(zip(header, [c.get("VarCharValue") for c in r["Data"]])) for r in rows[1:]]
    data = [{k: v for k, v in r.items() if not (k or "").startswith("__ivm_")} for r in data]
    return {
        "rows": data[:MAX_ROWS],
        "row_count": len(data[:MAX_ROWS]),
        "truncated": bool(page.get("NextToken")) or len(data) > MAX_ROWS,
        "data_scanned_bytes": scanned,
        "query_id": qid,  # find it in Athena -> Recent queries / CloudTrail
    }


if __name__ == "__main__":
    log("start", http=HTTP_MODE, auth=AUTH_ON, region=REGION, workgroup=WORKGROUP, catalog=ATHENA_CATALOG)
    if HTTP_MODE:
        mcp.run(transport="streamable-http")  # http://0.0.0.0:8080/mcp
    else:
        mcp.run()  # stdio: the AI app starts this script
