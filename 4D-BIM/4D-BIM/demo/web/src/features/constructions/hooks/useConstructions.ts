import { useQuery } from "@tanstack/react-query";
import { demoApi } from "@/api/status.api";

/** The demo has one construction, read from demo-data/construction.json. */
export function useConstruction(_code?: string) {
  return useQuery({ queryKey: ["construction"], queryFn: demoApi.construction, staleTime: Infinity });
}
