/**
 * Data layer of the 4D viewer. Same functions as the original demo client, but every call goes to this
 * app's API routes (/api/4d/<construction>/...), which read the lakehouse gold views.
 * `code` is the construction code (the `construction` column in the con_4d_* views).
 */
import { ApiError, type ApiErrorBody } from "@/bim4d/types/api.types";
import type { ConstructionPayload } from "@/lib/bim4d";
import type { ElementDetail, TaskDetail, TaskWithState, Timeline } from "@/bim4d/types/status.types";

const BASE = "/api/4d";

async function get<T>(path: string, params?: Record<string, string>): Promise<T> {
  const qs = params ? `?${new URLSearchParams(params)}` : "";
  const res = await fetch(`${BASE}${path}${qs}`, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    let body: ApiErrorBody = { code: "INTERNAL_ERROR", message: `Request failed (HTTP ${res.status})` };
    try {
      body = await res.json();
    } catch {
      /* keep the default message */
    }
    throw new ApiError(res.status, body);
  }
  return res.json() as Promise<T>;
}

const c = (code: string) => `/${encodeURIComponent(code)}`;

export const statusApi = {
  timeline: (code: string) => get<Timeline>(`${c(code)}/timeline`),

  tasks: (code: string, asOf: string) => get<TaskWithState[]>(`${c(code)}/tasks`, { as_of: asOf }),

  task: (code: string, taskCode: string, asOf: string) =>
    get<TaskDetail>(`${c(code)}/tasks/${encodeURIComponent(taskCode)}`, { as_of: asOf }),

  element: (code: string, gid: string, asOf: string) =>
    get<ElementDetail>(`${c(code)}/elements/${encodeURIComponent(gid)}`, { as_of: asOf }),
};

export const constructionApi = {
  get: (code: string) => get<ConstructionPayload>(`${c(code)}/construction`),
};
