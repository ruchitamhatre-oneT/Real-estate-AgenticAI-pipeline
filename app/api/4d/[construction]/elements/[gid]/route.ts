import { elementPayload, getModel, respond } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string; gid: string }> };

// GET /api/4d/<construction>/elements/<global_id>?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  const { construction, gid } = await params;
  const asOf = new URL(request.url).searchParams.get("as_of");
  return respond(async () => elementPayload(await getModel(construction), decodeURIComponent(gid), asOf));
}