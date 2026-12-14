# re-lakehouse MCP server (AI access to the gold layer)

Source of the Lambdas `re-lakehouse-mcp` (Function URL) and `re-lakehouse-mcp-gw` (API Gateway `tgtdczjdoj`).
Both run the same code. `_original/` is the code that was deployed on 2026-12-14, kept for comparison and rollback.

## Configuration (environment variables only)

| Variable | Required | Meaning |
|---|---|---|
| `AWS_REGION` | yes (set by Lambda) | Region of the lakehouse |
| `LAKEHOUSE_ACCOUNT` | yes | Account that owns the S3 table bucket |
| `TABLE_BUCKET` | yes | S3 table bucket (Athena catalog `s3tablescatalog/<TABLE_BUCKET>`) |
| `RAW_BUCKET` | yes | Bucket for Athena results (`athena-results/mcp/`) |
| `ATHENA_WORKGROUP` | yes | Workgroup for the AI's queries (see "cost control" below) |
| `PUBLIC_URL` | on Lambda | Base URL clients use (Function URL or API URL) |
| `COGNITO_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN` | on Lambda | Sign-in. The server refuses to start on Lambda without them |
| `PUBLIC_CLIENT_ID` | no | Public PKCE client for self-registering apps (Kiro, ChatGPT) |
| `ALLOWED_GROUP` | no | Cognito group that may query (default `gold-readers`) |
| `ALLOWED_REDIRECT_HOSTS` | no | Extra https hosts allowed as OAuth redirect targets, comma separated |
| `QUERY_TIMEOUT_S` | no | Cancel a query after this many seconds (default 25, below API Gateway's 30 s) |
| `AWS_PROFILE` | laptop only | Profile that assumes `re-ai-agent-role` |

No secrets are needed by the server itself: Cognito's client secret stays with claude.ai, AWS access comes from the
function's role. The previous code fell back to a personal account (`051618738585`, `ap-southeast-2`) when a variable
was missing; that fallback is removed.

## Changes in this version (vs `_original/`)

1. **Security fix: OAuth redirect check.** The old check compared prefixes, so `http://localhost.evil.com/...` and
   `http://localhost@evil.com/...` were accepted as redirect targets. Combined with the unsigned `state`, an attacker
   could send a victim a login link and receive the victim's authorization code (with the attacker's own PKCE
   verifier this yields the victim's token). Now the host is parsed and matched exactly. Tested.
2. PKCE (S256) required for the public client; unknown `client_id`s rejected at `/oauth/authorize`.
3. Fail-fast configuration; no account defaults in code; on Lambda, sign-in cannot be switched off by a missing variable.
4. JSON audit logs for every tool call and query (user, query id, bytes scanned, duration); no token text in logs.
5. Query timeout below the API Gateway limit, with backoff polling; SQL length limit; clear errors for denied or
   missing tables instead of a 500; Glue listing paginated.
6. View descriptions for the 4D, finance, corporate and customer-service views; sample-data views are marked.

## Deploy

`./package.ps1` builds `dist/re-lakehouse-mcp.zip` (python3.12, arm64). Then `aws lambda update-function-code ... --publish`
for both functions (commands in the script). Check after deploy: `GET <PUBLIC_URL>/.well-known/oauth-protected-resource`
answers, and a signed-in client can run `search_catalog`.

## Infrastructure follow-ups (not code)

- **One entry point.** The Function URL (`AuthType NONE`) and the API Gateway are two public doors to the same server.
  Keep the API Gateway (throttling, logs) and delete the Function URL, or the other way round.
- **Throttling and logs on the API.** Stage `$default` has no throttling and no access logs. Set e.g. 10 req/s burst 20,
  and enable access logs. Optional: a Cognito JWT authorizer on the route, so bad tokens stop at the gateway.
- **Reserved concurrency** on both functions (e.g. 10) to cap cost under abuse.
- **Cost control.** The role may start queries in any workgroup (`Resource: *`). Use a dedicated workgroup (e.g. `ai-gold`)
  with a per-query scan limit and enforced result location, and restrict `athena:StartQueryExecution` to its ARN.
- **Cognito.** MFA is off, deletion protection is inactive, passwords need no symbol. Turn on deletion protection now,
  and MFA (TOTP) for `gold-readers`.
- **Tracing / alarms.** X-Ray is off. Add CloudWatch alarms on Lambda errors and throttles.
