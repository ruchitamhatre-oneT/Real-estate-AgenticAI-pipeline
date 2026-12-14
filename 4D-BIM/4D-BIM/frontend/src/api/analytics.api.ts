import { api } from "./client";

export const analyticsApi = {
  config: () => api<{ driver: string; quicksight_enabled: boolean }>("/analytics/config"),
  embedUrl: (code: string) => api<{ url: string }>(`/constructions/${code}/analytics/embed-url`),
};
