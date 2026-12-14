import type { Construction } from "@/types/constructions.types";
import { api } from "./client";

export interface ConstructionCreate {
  code: string;
  name: string;
  location?: string;
  description?: string;
  stall_days?: number;
}

export type ConstructionUpdate = Partial<
  Pick<Construction, "name" | "location" | "description" | "stall_days" | "late_start_enabled" | "task_code_fallback" | "msp_task_code_field">
>;

export const constructionsApi = {
  list: () => api<Construction[]>("/constructions"),
  get: (code: string) => api<Construction>(`/constructions/${code}`),
  create: (body: ConstructionCreate) => api<Construction>("/constructions", { method: "POST", body }),
  update: (code: string, body: ConstructionUpdate) => api<Construction>(`/constructions/${code}`, { method: "PATCH", body }),
  archive: (code: string) => api<Construction>(`/constructions/${code}/archive`, { method: "POST" }),
  restore: (code: string) => api<Construction>(`/constructions/${code}/restore`, { method: "POST" }),
};
