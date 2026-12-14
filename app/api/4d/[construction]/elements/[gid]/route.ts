import { asOfParam, assertId, elementPayload, getModel, respond } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string; gid: string }> };

// GET /api/4d/<construction>/elements/<global_id>?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  return respond(async () => {
    const { construction, gid } = await params;
    const model = await getModel(assertId(construction, "construction"));
    return elementPayload(model, assertId(decodeURIComponent(gid), "element id"), asOfParam(request));
  });
}