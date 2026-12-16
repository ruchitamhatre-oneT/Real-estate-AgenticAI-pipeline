// Run after a production build. Use temporary credentials and no external services.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes, scryptSync } from "node:crypto";
import next from "next";

const email = "check@example.test";
const password = randomBytes(24).toString("hex");
const salt = randomBytes(32).toString("hex");
Object.assign(process.env, {
  NODE_ENV: "production", DEMO_EMAIL: email,
  DEMO_PASSWORD_HASH: salt + ":" + scryptSync(password, salt, 64).toString("hex"),
  SESSION_SECRET: randomBytes(32).toString("hex"), AI_PROVIDER: "gemini",
  GEMINI_API_KEY: " ", OPENAI_API_KEY: "", ATHENA_DATA_SOURCE: "fixture", AWS_REGION: "us-east-1",
});
// Synthetic warm cache for this process only. No queries leave the test.
const fixtures = {
  con_project_scorecard: [
    { project_id: "P01", project_name: "Alpha", health_status: "Delayed", delay_days: 12, budget_sar: 500, actual_cost_sar: 400 },
    { project_id: "P16", project_name: "Beta", health_status: "At Risk", delay_days: 45, actual_progress_pct: 42, planned_progress_pct: 50 },
  ],
  "con_4d_task_status?construction=construction1": [{ task_name: "First floor", needs_attention: true, status: "delayed" }],
  re_installments: [{ is_due: true, due_amount_sar: 100, collected_amount_sar: 75, outstanding_sar: 25, ageing_bucket: "1-30" }],
  re_inventory_summary: [{ re_project_id: "A", total_units: 10, units_sold: 7, units_available: 3 }],
  re_sales_monthly: [{ booking_month: "2026-10-01", booking_value_sar: 400 }],
  fin_cash_position_monthly: [{ month: "2026-10", closing_cash_sar: 310 }],
};
globalThis.__athena = {
  cache: new Map(Object.entries(fixtures).map(([key, rows]) => [key, { at: Date.now(), rows }])),
  client: { send: async () => { throw Error("External queries disabled in test"); } },
  inflight: new Map(), failures: new Map(),
};
const app = next({ dev: false, hostname: "127.0.0.1" });
await app.prepare();
const server = createServer(app.getRequestHandler());
await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const get = (path, cookie = "") => fetch(origin + path, { redirect: "manual", headers: { cookie } });
const submit = (fields, cookie = "") => fetch(origin + "/api/session", {
  method: "POST", redirect: "manual", headers: { origin, cookie }, body: new URLSearchParams(fields),
});
try {
  assert.match(await (await get("/login")).text(), /Sign in to Con-dash/);
  assert.equal((await get("/overview")).status, 307);
  assert.equal((await get("/api/chat")).status, 401);
  assert.equal((await get("/api/4d/construction1/timeline")).status, 401);
  assert.equal((await get("/models/construction1/v1/elements.json")).status, 401);
  const login = await submit({ email, password });
  assert.equal(login.status, 303);
  const set = login.headers.get("set-cookie");
  assert.match(set, /HttpOnly/i);
  const cookie = set.split(";")[0];
  const dashboard = await (await get("/overview", cookie)).text();
  assert.match(dashboard, /Ask AI/);
  assert.match(dashboard, /Google Gemini/);
  const chat = await fetch(origin + "/api/chat", { method: "POST",
    headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ page: "/overview", messages: [{ role: "user", content: "Show progress" }] }),
  });
  assert.equal(chat.status, 503);
  assert.match(await chat.text(), /GEMINI_API_KEY/);
  for (const [question, expected] of [
    ["what projects are delayed", "1 of 2 projects are marked Delayed"],
    ["Which projects are behind schedule?", "P16 (45d)"],
    ["Why is this project at risk?", "8.00 percentage points behind"],
    ["Compare planned and actual progress for this project.", "42.0%"],
    ["Which tasks need attention?", "First floor"],
    ["Compare project costs against budgets.", "80.0%"],
    ["What is our collection rate?", "75%"],
    ["How much is outstanding by ageing bucket?", "SAR 25"],
    ["Summarize inventory and booking trends.", "7 of 10"],
    ["Summarize our latest cash position.", "SAR 310"],
  ]) {
    const start = performance.now();
    const response = await fetch(origin + "/api/chat", { method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ page: /this project|tasks/.test(question) ? "/projects/P16" : "/overview",
        messages: [{ role: "user", content: question }] }),
    });
    const body = await response.text();
    assert.equal(response.status, 200);
    const events = body.trim().split("\n").map(line => JSON.parse(line));
    assert(events[0].direct && events[1].text.includes(expected) && events[2].source && events[3].done, question);
    if (question === "what projects are delayed") assert.deepEqual(events[0].links, ["P01"]);
    console.log("PASS", Math.round(performance.now() - start), "ms", question);
  }
  const logout = await submit({ action: "logout" }, cookie);
  assert.match(logout.headers.get("set-cookie"), /expires=Thu, 01 Jan 1970/i);
  console.log("PASS login, protected routes, dashboard shell, missing API key and logout");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  server.close();
  await app.close();
}
