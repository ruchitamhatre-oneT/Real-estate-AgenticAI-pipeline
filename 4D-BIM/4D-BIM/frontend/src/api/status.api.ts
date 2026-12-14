import type { Dashboard, ElementDetail, MatchReport, TaskDetail, TaskWithState, Timeline } from "@/types/status.types";
import { api } from "./client";

export const statusApi = {
  timeline: (code: string) => api<Timeline>(`/constructions/${code}/timeline`),
  element: (code: string, globalId: string, asOf: string) =>
    api<ElementDetail>(`/constructions/${code}/elements/${encodeURIComponent(globalId)}`, { query: { as_of: asOf } }),
  tasks: (code: string, asOf: string) => api<TaskWithState[]>(`/constructions/${code}/tasks`, { query: { as_of: asOf } }),
  task: (code: string, taskCode: string, asOf: string) =>
    api<TaskDetail>(`/constructions/${code}/tasks/${encodeURIComponent(taskCode)}`, { query: { as_of: asOf } }),
  dashboard: (code: string, asOf: string) => api<Dashboard>(`/constructions/${code}/dashboard`, { query: { as_of: asOf } }),
  matchReport: (code: string) => api<MatchReport>(`/constructions/${code}/match-report`),
};
