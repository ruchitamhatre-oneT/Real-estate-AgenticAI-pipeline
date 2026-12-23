# Con-dash project guide

Con-dash is a real estate and construction dashboard built with Next.js 16 App Router, React 19 and TypeScript. It reads Gold views through Amazon Athena and combines construction schedules with a 3D building model. This guide describes the repository as of 16 December 2026. AWS deployment state is separate.

Follow the framework instructions in [AGENTS.md](./AGENTS.md). Read the relevant installed Next.js guide under `node_modules/next/dist/docs/app/` before writing code.

## Run locally

1. Run `npm ci` from the repository root for a clean install.
2. If you need a local environment file, copy `.env.example` to `.env` without overwriting existing settings. Set `AWS_REGION` and `ATHENA_DATA_SOURCE`. The database defaults to `gold` and the workgroup to `primary`. Set `ATHENA_OUTPUT_S3` if the workgroup has no results location.
3. Use the AWS SDK credential chain with an authorized profile, role or temporary credentials. Keep credentials out of commits, browser code and logs.
4. Run `npm run demo:setup` once on a new checkout. It creates a random session secret and a salted scrypt password hash in `.env.local`. Save the generated login from `.env.demo-login.txt` privately and delete that file. Both files are ignored by Git.
5. Set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` in `.env.local` for live chat. The default model is `gemini-4-hydrogen`. Verify free-tier status in Google AI Studio. Each question normally makes two requests, sending recent turns and the page path, then selected dashboard metrics. Only use approved demo data. Google may use free-tier content to improve products. OpenAI requires explicitly setting `AI_PROVIDER=openai` and `OPENAI_API_KEY`. There is no automatic fallback.
6. Run `npm run dev` and open `/login`. Server startup warms the cache and can issue Athena queries before the first page visit.

## Vercel preview

- Import the repository root. `app` handles all browser traffic including `/api/chat`, `/api/4d/*` and `/models/*`. The separate `mcp-server` has no public route or caller. The dashboard uses Athena directly, so no service binding is needed.
- Configure server environment variables in Vercel. Use `DEMO_EMAIL`, `DEMO_PASSWORD_HASH` and `SESSION_SECRET` for sign-in, `AI_PROVIDER=gemini`, `GEMINI_API_KEY` and optionally `GEMINI_MODEL` for chat. Never upload local login files. Restrict preview access.
- Preserve the dashboard variable names in `.env.example`. The existing `DASH_AWS_ACCESS_KEY_ID` and `DASH_AWS_SECRET_ACCESS_KEY` pair takes precedence when both are populated. For temporary SSO credentials, leave that pair empty and use `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` together. Verify that the host supplies the intended `AWS_REGION` and credentials before deploying. Vercel loads data on demand per instance.
- Keep the existing Lambda for external MCP clients. The private Vercel ASGI app returns 503 until configured. See `mcp-server/main.py` for required Cognito and lakehouse settings, plus optional `MCP_AWS_SESSION_TOKEN`. Vercel project environments are shared. Separate variable names do not isolate credentials. Leave MCP credentials unset when unused.
- Run `vercel dev --local` for local routing checks. Verify login, dashboard data and chat, and check that `/mcp` does not reach Python. Use a protected preview before a live demo.

## Demo sign-in and assistant

- For a presentation, build once with `npm run build -- --webpack`, then use `npm start`. Sign in and open Overview and P16 before presenting so Athena can populate the cache. Confirm the displayed figures and try each page's suggested questions.
- `lib/ai/quick.ts` calculates suggested answers directly from dashboard feeds, even with no model key. These are labelled Dashboard answer. Other questions use the configured provider and may send recent quick answers as chat history. Keep the quick-answer checks in `scripts/check-demo.mjs` aligned with any new suggestions.
- `proxy.ts` gates the dashboard, APIs and local model assets. Sign-in, session handling and configuration health remain public. `lib/session.ts` verifies the eight-hour session. The single demo account can access the whole portfolio. Use HTTPS on hosted deployments.
- `components/ChatPanel.tsx` keeps the current conversation in memory per page. `app/api/chat/route.ts` checks the session and limits requests per process. `lib/ai/provider.ts` selects the endpoint and `lib/ai/chat.ts` streams responses. `lib/ai/tools.ts` limits dashboard data to predefined metrics and labels sample cash data.
- Before adding enterprise users, replace demo identity lookup with SSO, enforce each user's data scope before aggregating results, and resolve provider access on the server. The current single-account setup has no tenant isolation.
- After a production build, run `node scripts/check-demo.mjs` for an isolated local login and logout check with external services disabled.

## Find the relevant code

| Area | Start here |
| --- | --- |
| Navigation | `app/page.tsx` redirects to `/overview`. See `app/overview/Directory.tsx` and `components/Shell.tsx`. |
| Pre-sales | `app/pre-sales/page.tsx` and `lib/presales.ts` handle the funnel, bookings and inventory. |
| Post-sales | `app/post-sales/` and `lib/postsales.ts` cover collections, possessions, snags and optional customer service data. |
| Projects | `app/projects/` contains the portfolio and `[id]/page.tsx` detail route. See `components/Construction4D.tsx` for the viewer integration. |
| Executive | `app/executive/page.tsx` loads the scorecard and financial and strategy feeds. Tab content lives in `ExecutiveView.tsx` and `ExecutiveExtra.tsx`. |
| Shared UI | Reuse `components/ui.tsx`, `components/Tabs.tsx`, `components/charts.tsx` and `lib/format.ts` for consistent charts, currency and percentages. |

## Change a metric or feed

- Check [KPI definitions](./docs/KPI_DEFINITIONS.md) and the [data schema](./docs/DATA_SCHEMA.md) against the current Gold job and consuming page. [Architecture notes](./docs/ARCHITECTURE.md) include future plans and an older feature list. Some executive and customer service feeds use sample data.
- Trace changes through the active Bronze, Silver and Gold jobs in `pipeline/glue/`. See [pipeline notes](./pipeline/README.md) for job settings and [sample data](./pipeline/dummy-data/README.md) for fixtures. Leave `_original/` snapshots intact.
- Keep AWS access server-side. Use `getView` in `lib/athena.ts` with a typed view name and supported filters. Fetch independent feeds concurrently. Use `loaded` from `lib/types.ts` for required feeds and isolate optional failures to the affected panel or tab. Missing data should remain distinguishable from zero.
- Review `lib/warmup.ts` when adding frequently used views. `instrumentation.ts` starts periodic warming. Concurrent reads share a query, expired rows can be served during refresh, and failures are cached. The default cache lifetime is ten minutes. Allow for this when checking new data.
- The [MCP server](./mcp-server/README.md) is a separate Gold consumer. Check `mcp-server/re_lakehouse_server.py` when changing shared view contracts.

## Work on 4D BIM

The bundled example is `/projects/P16`. In `lib/fourd.ts`, project ID `P16` maps to construction code `construction1` and model version 1. The project route uses the ID while `app/api/4d/[construction]/` uses the construction code.

- `lib/bim4d.ts` assembles schedule, task, element and timeline data. Progress history is optional. Check actual view availability before assuming it has been deployed.
- `bim4d/` contains the React Three Fiber scene, React Query hooks, Zustand store and detail panels. Keep API responses aligned with `bim4d/types/`.
- Publish matching `model.glb` and `elements.json` files in a new version folder under `public/models/<construction>/vN/`, then update the mapping. Model URLs are cached as immutable. For external hosting, check `NEXT_PUBLIC_FOURD_MODEL_BASE_URL` and the content security policy in `next.config.ts`.
- P16 uses cost weighting to match the scorecard. Compare both progress figures after changing calculations. See [4D integration notes](./docs/4D_INTEGRATION.md).

## Verify changes

- Run `npm run typecheck` for TypeScript changes and `npm run build` for production build checks. Use `npm start` after a successful build. There are no root test or lint scripts.
- Check the affected route with data and inspect its empty or error state. For 4D changes, load P16, move the timeline, select a task and inspect an element. Also check a project without a model.
- `GET /api/health` checks configuration only. A 200 response does not verify AWS permissions, Gold views or model loading. Report which live checks were possible.
