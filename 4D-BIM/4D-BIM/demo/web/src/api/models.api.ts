import { DATA_URL } from "@/lib/config";

export const modelsApi = {
  glbUrl: async (_id: string) => ({ url: `${DATA_URL}/model.glb`, version_no: 1 }),
};
