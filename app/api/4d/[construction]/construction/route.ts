import { assertId, constructionPayload, getModel, respond } from "@/lib/bim4d";

type Ctx = { params: Promise<{ construction: string }> };

// GET /api/4d/<construction>/construction
export async function GET(_request: Request, { params }: Ctx) {
  return respond(async () => {
    const { construction } = await params;
    return constructionPayload(await getModel(assertId(construction, "construction")));
  });
}