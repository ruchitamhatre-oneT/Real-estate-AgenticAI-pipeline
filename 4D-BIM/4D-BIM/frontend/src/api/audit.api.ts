import { request } from "./client";

export interface AuditEntry {
  id: string;
  created_at: string | null;
  user_email: string;
  action: string;
  entity: string;
  entity_id: string;
  construction_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
}

export const auditApi = {
  list: async (page: number, pageSize = 50) => {
    const res = await request<AuditEntry[]>("/audit", { query: { page, page_size: pageSize } });
    return { items: res.data, total: Number(res.meta.total ?? 0) };
  },
};
