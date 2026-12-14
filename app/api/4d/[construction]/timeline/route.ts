import { getModel, respond, timelinePayload } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string }> };

// GET /api/4d/<construction>/timeline
export async function GET(_request: Request, { params }: Ctx) {
  const { construction } = await params;
  return respond(async () => timelinePayload(await getModel(construction)));
}