import { assertId, getModel, respond, timelinePayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string }> };

// GET /api/4d/<construction>/timeline
export async function GET(_request: Request, { params }: Ctx) {
  return respond(async () => {
    const { construction } = await params;
    return timelinePayload(await getModel(assertId(construction, "construction")));
  });
}