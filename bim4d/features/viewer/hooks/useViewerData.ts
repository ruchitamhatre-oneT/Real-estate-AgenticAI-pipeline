import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { constructionApi, statusApi } from "@/bim4d/api/status.api";
import { DEFAULT_STATUS_META, segmentAt } from "@/bim4d/lib/status";
import type { Status, Timeline } from "@/bim4d/types/status.types";

/** Construction header data, including the URL of the active model's GLB. */
export function useConstruction(code: string) {
  return useQuery({ queryKey: ["construction", code], queryFn: () => constructionApi.get(code), enabled: !!code, staleTime: 5 * 60_000 });
}

/** Keyed by the active model id so a newly published model version reloads the timeline. */
export function useTimeline(code: string, modelId?: string | null) {
  return useQuery({ queryKey: ["timeline", code, modelId ?? null], queryFn: () => statusApi.timeline(code), enabled: !!code && !!modelId });
}

export function useElementDetail(code: string, gid: string | null, asOf: string) {
  return useQuery({
    queryKey: ["element", code, gid, asOf],
    queryFn: () => statusApi.element(code, gid as string, asOf),
    enabled: !!gid,
    placeholderData: keepPreviousData,
  });
}

export function useTaskDetail(code: string, taskCode: string | null, asOf: string) {
  return useQuery({
    queryKey: ["task", code, taskCode, asOf],
    queryFn: () => statusApi.task(code, taskCode as string, asOf),
    enabled: !!taskCode,
    placeholderData: keepPreviousData,
  });
}

export interface ElementInfo {
  gid: string;
  group: number;
  level: number;
  cls: string;
  name: string;
}

export interface StatusAt {
  status: Status;
  pct: number;
}

/** Indexes built once per timeline response. */
export function useTimelineIndex(t?: Timeline) {
  return useMemo(() => {
    const elements = new Map<string, ElementInfo>();
    const byTask = new Map<string, string[]>();
    if (!t) return { elements, byTask };
    for (const [gid, group, level, cls, name] of t.elements) {
      elements.set(gid, { gid, group, level, cls: t.classes[cls] ?? "", name });
      if (group >= 0) {
        for (const code of t.groups[group].task_codes) {
          const list = byTask.get(code) ?? [];
          list.push(gid);
          byTask.set(code, list);
        }
      }
    }
    return { elements, byTask };
  }, [t]);
}

/** Status of every element and task on `asOf` – a pure lookup in the segments the backend computed. */
export function useStatusAt(t: Timeline | undefined, asOf: string) {
  return useMemo(() => {
    const groupStatus: StatusAt[] = (t?.groups ?? []).map((g) => {
      const s = segmentAt(g.segments, asOf);
      return { status: s.status, pct: s.pct };
    });
    const taskStatus = new Map<string, StatusAt>();
    for (const task of t?.tasks ?? []) {
      const s = segmentAt(task.segments, asOf);
      taskStatus.set(task.task_code, { status: s.status, pct: s.pct });
    }
    const elementCounts: Record<Status, number> = {
      completed: 0, in_progress: 0, delayed: 0, stalled: 0, late_start: 0, not_started: 0, no_link: 0,
    };
    for (const [, group] of t?.elements ?? []) {
      elementCounts[group >= 0 ? groupStatus[group].status : "no_link"] += 1;
    }
    return { groupStatus, taskStatus, elementCounts, meta: t?.statuses ?? DEFAULT_STATUS_META };
  }, [t, asOf]);
}
