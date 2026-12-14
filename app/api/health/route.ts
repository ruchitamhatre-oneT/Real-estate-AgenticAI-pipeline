import { config } from "@/lib/config";
import { errorMessage } from "@/lib/log";

export const dynamic = "force-dynamic";

/**
 * GET /api/health for load balancers and uptime checks. Checks configuration only (no Athena query),
 * so it is cheap to call often. 503 means the server is missing settings.
 */
export async function GET() {
  try {
    config();
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ status: "misconfigured", detail: errorMessage(e) }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
