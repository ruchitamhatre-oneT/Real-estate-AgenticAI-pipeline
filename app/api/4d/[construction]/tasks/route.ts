import { getModel, respond, tasksPayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string }> };

// GET /api/4d/<construction>/tasks?as_of=YYYY-MM-DD
export async function GET(request: Request, { params }: Ctx) {
  const { construction } = await params;
  const asOf = new URL(request.url).searchParams.get("as_of");
  return respond(async () => tasksPayload(await getModel(construction), asOf));
}