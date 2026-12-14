# Dashboard architecture: today and target

## Target platform

Source systems (Redshift, Aurora, DynamoDB) land in S3, then move through Bronze, Silver and Gold on
S3 Tables (Iceberg). DataZone holds the glossary, catalog, data products and lineage. Lake Formation
enforces fine-grained access. Gold is served to BI tools (QuickSight, Power BI), to this dashboard,
and to approved LLM agents through one governed front door.

Principle: glossary first, AI last. A dataset is not tagged AI-approved until its glossary terms,
published data product and lineage exist.

## Today (development)

```
Browser  ->  Next.js server (lib/athena.ts)  ->  Athena  ->  gold views
                  uses personal SSO keys from .env
```

- Pages call `getView("<view name>")` in `lib/athena.ts`. This is the only file that talks to AWS.
- Credentials are temporary SSO keys in `.env`. They expire and belong to one person.
- The browser never receives AWS keys, only rows of data.
- Overview, Pre-Sales, Post-Sales, Projects and the Executive performance and risk tabs read real
  gold tables. Customer Service tickets and CSAT, and the Executive cash, strategy and capital
  tabs, are not built yet.

## Target (production)

```
Browser  ->  Next.js server  ->  API Gateway  ->  Lambda  ->  Athena  ->  gold views
                                 (auth, throttle)  (entitlement check,     (Lake Formation
                                                    allow-listed query,     filters rows/columns)
                                                    audit log)

LLM agent -> MCP server ------>  same API Gateway + Lambda front door
```

Why read through an API instead of calling Athena directly:

| Concern | Direct Athena (today) | Through API Gateway + Lambda |
|---|---|---|
| Credentials | Keys for the app, or one person's SSO session | App holds only an API token. AWS access stays in Lambda's IAM role. |
| Who is asking | Athena sees the app, not the user | The API knows the user and passes it to the entitlement check |
| Access control | Whoever holds the keys can run any query they are allowed | Lambda runs only approved, named queries. Lake Formation limits rows and columns. |
| Audit | CloudTrail shows the app role | Every request logged with user, view, time |
| Reuse | Each consumer builds its own Athena code | Dashboard, agents and other apps share one front door and one set of rules |
| Change | A new client or backend change touches the app | The app calls the same API. Backend changes behind it. |
| Speed and cost | Every page load can start an Athena query | The API can cache and rate-limit |
| AI safety | Not applicable | Agents never touch storage. They get the same checked answers as the dashboard. |

## How the switch fits the current code (about one file)

1. Replace the body of `getView()` in `lib/athena.ts`. It would call
   `GET {API_BASE_URL}/views/{name}` with a token instead of running Athena queries.
2. Keep the return shape `{ data, error }`. No page, chart or component changes.
3. Replace the `ATHENA_*` and `AWS_*` entries in `.env` with `API_BASE_URL` and the token setting.
4. Build the Lambda to run an allow-listed query per view name, the same list as `VIEWS` in
   `lib/athena.ts`, and return JSON with numeric fields already converted.

## Multi-client use

One deployment per client, each with its own API URL, role and data. The dashboard code stays the
same. It needs a small per-client config (name, currency, thresholds) and a Gold data contract:
the same view names and column names for every client. Where a client's columns differ, map them
in the Gold layer, not in the website.

## Order of work

1. Agree the Gold views and fill the remaining gaps (customer tickets and CSAT).
2. Publish them as data products in DataZone with glossary terms and lineage.
3. Set Lake Formation permissions for a dashboard role.
4. Build the API Gateway and Lambda layer, then point `getView()` at it.
5. Add the MCP front door and the AI features last.

## Decisions and context (December 2026)

- **No QuickSight.** QuickSight could not read the Iceberg/S3 Tables gold layer well, so this website replaces it.
  The QuickSight SPICE refresh steps were removed from the `re-lakehouse-pipeline` state machine on 2026-12-14
  (it now ends after Gold). Live definition: `pipeline/stepfunctions/re-lakehouse-pipeline.asl.json`; previous one in
  `pipeline/stepfunctions/_original/`.
- **Pipeline trigger.** EventBridge rule `re-raw-upload-rule` (S3 object created, `raw/*.csv|*.json` in
  `re-lakehouse-raw-ot`) starts the state machine: wait 90 s for the batch, de-duplicate concurrent runs,
  then `re-01-bronze` -> `re-02-silver` -> `re-03-gold`.
- **AI access to Gold (MCP), secured with Cognito.** Being added alongside the website:
  - User Pool `ap-south-1_Om4DmUe3B`, hosted UI domain `re-lakehouse-ot-904188855316`, access group `gold-readers`.
  - App clients: `7m7ddqbgq85of7tdt5csccpkdj` (server side, token validation in the Lambdas) and
    `4rrp76nl8kcdvkgm0q4ifrpg9i` (public/browser client, hosted-UI login).
  - Entry points: API Gateway HTTP API `tgtdczjdoj` -> Lambda `re-lakehouse-mcp-gw`, and the Function URL of Lambda
    `re-lakehouse-mcp`. Both check the JWT and `gold-readers` membership inside the Lambda (no gateway authorizer) and
    query Athena (workgroup `primary`) on the same gold views as the website.
  - **Website login should reuse this pool** (browser client + `gold-readers`, or a separate `dashboard-users` group),
    so one identity covers the dashboard and the AI tools. When the website moves off personal SSO keys, its server can
    call the same gateway with the user's token instead of holding AWS keys.
  - Keep in mind: the `con_*`, `re_*`, `fin_*`, `corp_*` gold views and their column names are now read by three
    consumers (website, MCP Lambdas, pipeline checks). Renaming a view or column needs all three updated.
  - Auth failures only show in the Lambdas' CloudWatch logs, not in API Gateway access logs. Adding a Cognito JWT
    authorizer on the HTTP API would reject bad tokens at the gateway.
