import { getModel, respond, taskPayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string; code: string }> };

// GET /api/4d/<construction>/tasks/<task_code>?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  const { construction, code } = await params;
  const asOf = new URL(request.url).searchParams.get("as_of");
  return respond(async () => taskPayload(await getModel(construction), code, asOf));
}