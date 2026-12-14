import type { ImportRecord, ImportSummary } from "@/types/imports.types";
import { api } from "./client";

export const importsApi = {
  list: (code: string) => api<ImportSummary[]>(`/constructions/${code}/imports`),
  create: (code: string, kind: "schedule" | "progress", upload_id: string) =>
    api<ImportRecord>(`/constructions/${code}/imports`, { method: "POST", body: { kind, upload_id } }),
  get: (id: string) => api<ImportRecord>(`/imports/${id}`),
  confirm: (id: string) => api<ImportRecord>(`/imports/${id}/confirm`, { method: "POST" }),
  discard: (id: string) => api<ImportRecord>(`/imports/${id}/discard`, { method: "POST" }),
  errorsCsvUrl: (id: string) => `/api/v1/imports/${id}/errors.csv`,
};
