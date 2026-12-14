import type { Job, ModelVersion } from "@/types/constructions.types";
import { api } from "./client";

export const modelsApi = {
  list: (code: string) => api<ModelVersion[]>(`/constructions/${code}/models`),
  create: (code: string, upload_id: string) =>
    api<{ model: ModelVersion; job: Job }>(`/constructions/${code}/models`, { method: "POST", body: { upload_id } }),
  activate: (id: string) => api<ModelVersion>(`/models/${id}/activate`, { method: "POST" }),
  glbUrl: (id: string) => api<{ url: string; version_no: number }>(`/models/${id}/glb-url`),
  setLinks: (code: string, global_ids: string[], task_codes: string[]) =>
    api<{ updated: number }>(`/constructions/${code}/elements/links`, { method: "PUT", body: { global_ids, task_codes } }),
  job: (id: string) => api<Job>(`/jobs/${id}`),
};
