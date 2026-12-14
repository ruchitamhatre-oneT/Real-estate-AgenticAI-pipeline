import { asOfParam, assertId, getModel, respond, tasksPayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string }> };

// GET /api/4d/<construction>/tasks?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  return respond(async () => {
    const { construction } = await params;
    return tasksPayload(await getModel(assertId(construction, "construction")), asOfParam(request));
  });
}