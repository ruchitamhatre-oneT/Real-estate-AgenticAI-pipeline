import { asOfParam, assertId, getModel, respond, taskPayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string; code: string }> };

// GET /api/4d/<construction>/tasks/<task_code>?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  return respond(async () => {
    const { construction, code } = await params;
    const model = await getModel(assertId(construction, "construction"));
    return taskPayload(model, assertId(code, "task code"), asOfParam(request));
  });
}