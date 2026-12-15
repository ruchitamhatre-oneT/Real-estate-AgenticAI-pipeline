"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";

import { Box, Loader2 } from "lucide-react";

import { useConstruction, useStatusAt, useTimeline, useTimelineIndex } from "@/bim4d/features/viewer/hooks/useViewerData";

import { useViewerStore } from "@/bim4d/store/viewerStore";
import { TaskListPanel } from "@/bim4d/components/panels/TaskListPanel";
import { DetailsPanel } from "@/bim4d/components/panels/DetailsPanel";
import { TimelineSlider } from "@/bim4d/components/viewer/TimelineSlider";
import { ViewerToolbar } from "@/bim4d/components/viewer/ViewerToolbar";
import { StatusLegend } from "@/bim4d/components/viewer/StatusLegend";
import { EmptyState, Spinner } from "@/bim4d/components/ui";
import { errorMessage } from "@/bim4d/api/errorCodes";
import { useDebounce } from "@/bim4d/hooks/useDebounce";
import { setQuery } from "@/bim4d/lib/url";
import { isIsoDate } from "@/lib/dates";
import type { Status } from "@/bim4d/types/status.types";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { statusApi } from "@/bim4d/api/status.api";
import { makeQueryClient } from "@/bim4d/lib/queryClient";
import "@/bim4d/styles/reset.css";
import "@/bim4d/styles/bim4d.css";

const BimViewer = dynamic(() => import("@/bim4d/components/viewer/BimViewer"), {
  ssr: false,
  loading: () => <Spinner className="h-full" label="Starting 3D viewer…" />,
});

function HoverTip({ names, statusOf, meta }: { names: Map<string, { name: string; cls: string }>; statusOf: (g: string) => { status: Status; pct: number }; meta: Record<Status, { label: string; color: string }> }) {
  const hovered = useViewerStore((s) => s.hovered);
  if (!hovered) return null;
  const info = names.get(hovered);
  const st = statusOf(hovered);
  return (
    <div className="pointer-events-none absolute right-3 top-3 z-10 max-w-xs rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-sm">
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{info?.cls.replace(/^Ifc/, "")}</div>
      <div className="font-medium text-slate-800">{info?.name || hovered}</div>
      <div className="mt-0.5 flex items-center gap-1">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta[st.status].color }} />
        {meta[st.status].label}
        {st.status !== "no_link" && ` · ${Math.round(st.pct)}%`}
      </div>
    </div>
  );
}

/** Starts loading an element's details while the pointer rests on it, so the panel is ready when it is clicked.
 *  Its own component, so hover changes do not re-render the whole viewer page. */
function HoverPrefetch({ code, asOf }: { code: string; asOf: string }) {
  const queryClient = useQueryClient();
  const hovered = useViewerStore((s) => s.hovered);
  const settled = useDebounce(hovered, 150);
  useEffect(() => {
    if (!settled || !asOf) return;
    void queryClient.prefetchQuery({
      queryKey: ["element", code, settled, asOf],
      queryFn: () => statusApi.element(code, settled, asOf),
    });
  }, [settled, asOf, code, queryClient]);
  return null;
}

function ViewerPage({ code }: { code: string }) {
  const search = useSearchParams();
  const pathname = usePathname();
  const construction = useConstruction(code);
  const c = construction.data;
  const timeline = useTimeline(code, c?.active_model?.status === "ready" ? c.active_model.id : null);
  const t = timeline.data;
  const glbUrl = c?.glb_url ?? null;
  const { elements, byTask } = useTimelineIndex(t);

  const [asOf, setAsOf] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedTask, setSelectedTask] = useState<string | null>(null);
  const [legendFilter, setLegendFilter] = useState<Status | null>(null);
  const requestFocus = useViewerStore((s) => s.requestFocus);

  // initial date + deep links (?date=, ?task=, ?element=)
  useEffect(() => {
    if (!t || asOf) return;
    const d = search.get("date");
    setAsOf(isIsoDate(d) ? d : t.today);
    const task = search.get("task");
    const el = search.get("element");
    if (task) {
      setSelectedTask(task);
      setSelected(new Set(byTask.get(task) ?? []));
      setTimeout(requestFocus, 600);
    } else if (el) {
      setSelected(new Set([el]));
      setTimeout(requestFocus, 600);
    }
  }, [t, asOf, search, byTask, requestFocus]);

  const date = asOf || t?.today || "";
  const detailDate = useDebounce(date, 300);



  // keep the view in the URL (refresh / share / back restore it); replace = no history entry per click
  useEffect(() => {
    if (!t || !asOf || !detailDate) return;
    const single = !selectedTask && selected.size === 1 ? [...selected][0] : null;
    setQuery({ date: detailDate !== t.today ? detailDate : null, task: selectedTask, element: single }, "replace", pathname);
  }, [t, asOf, detailDate, selectedTask, selected, pathname]);
  const { groupStatus, taskStatus, elementCounts, meta } = useStatusAt(t, date);

  const statusAt = useCallback(
    (gid: string) => {
      const e = elements.get(gid);
      if (!e || e.group < 0) return { status: "no_link" as Status, pct: 0 };
      return groupStatus[e.group] ?? { status: "no_link" as Status, pct: 0 };
    },
    [elements, groupStatus],
  );
  const statusOf = useCallback((gid: string) => statusAt(gid).status, [statusAt]);

  const levelOf = useMemo(() => {
    const m = new Map<string, number>();
    for (const [gid, e] of elements) m.set(gid, e.level);
    return m;
  }, [elements]);

  const colors = useMemo(() => {
    const out = {} as Record<Status, string>;
    for (const [k, v] of Object.entries(meta)) out[k as Status] = v.color;
    return out;
  }, [meta]);

  const taskCounts = useMemo(() => {
    const out: Record<Status, number> = { completed: 0, in_progress: 0, delayed: 0, stalled: 0, late_start: 0, not_started: 0, no_link: 0 };
    for (const task of t?.tasks ?? []) {
      if (!task.in_current_schedule) continue;
      const s = taskStatus.get(task.task_code);
      if (s) out[s.status] += 1;
    }
    return out;
  }, [t, taskStatus]);

  const onPick = useCallback((gid: string, additive: boolean) => {
    setSelectedTask(null);
    setLegendFilter(null);
    setSelected((prev) => {
      if (!additive) return prev.size === 1 && prev.has(gid) ? prev : new Set([gid]);
      const next = new Set(prev);
      if (next.has(gid)) next.delete(gid);
      else next.add(gid);
      return next;
    });
  }, []);

  const onFocusPick = useCallback(
    (gid: string) => {
      setSelectedTask(null);
      setSelected(new Set([gid]));
      setTimeout(requestFocus, 0);
    },
    [requestFocus],
  );

  const clear = useCallback(() => {
    setSelected(new Set());
    setSelectedTask(null);
    setLegendFilter(null);
  }, []);

  const selectTask = (taskCode: string) => {
    if (selectedTask === taskCode) return clear();
    setLegendFilter(null);
    setSelectedTask(taskCode);
    setSelected(new Set(byTask.get(taskCode) ?? []));
    setTimeout(requestFocus, 0);
  };

  const selectStatus = (s: Status | null) => {
    setLegendFilter(s);
    setSelectedTask(null);
    if (!s) return setSelected(new Set());
    const gids: string[] = [];
    for (const gid of elements.keys()) if (statusOf(gid) === s) gids.push(gid);
    setSelected(new Set(gids));
  };

  const loadError = construction.error || timeline.error;
  if (loadError) return <p className="p-6 text-sm text-red-600">{errorMessage(loadError)}</p>;
  if (!c || timeline.isLoading) return <Spinner className="flex-1" label="Loading 4D data…" />;
  if (!t) return null;

  const modelState = c.active_model?.status;
  const noModel = !c.active_model;
  const noTasks = t.tasks.length === 0;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <TaskListPanel tasks={t.tasks} statusAt={taskStatus} meta={meta} selectedTask={selectedTask} onSelect={selectTask} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          {noModel || modelState !== "ready" ? (
            <div className="flex h-full items-center justify-center">
              {c.status === "processing" ? (
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <Loader2 className="h-5 w-5 animate-spin" /> The IFC model is being processed. This page updates automatically.
                </div>
              ) : (
                <EmptyState icon={<Box className="h-10 w-10" />} title="No 3D model yet">
                  No 3D model has been published for this project.
                </EmptyState>
              )}
            </div>
          ) : glbUrl ? (
            <>
              <BimViewer url={glbUrl} statusOf={statusOf} colors={colors} levelOf={levelOf} selected={selected} onPick={onPick} onFocusPick={onFocusPick} onClear={clear} />
              <ViewerToolbar levels={t.levels} hasSelection={selected.size > 0} />
              <StatusLegend meta={meta} counts={elementCounts} active={legendFilter} onToggle={selectStatus} />
              <HoverTip names={elements} statusOf={statusAt} meta={meta} />
              <HoverPrefetch code={code} asOf={detailDate} />
              {noTasks && (
                <div className="absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 shadow">
                  No schedule imported yet. All elements show as “No schedule link”.
                </div>
              )}
            </>
          ) : (
            <Spinner className="h-full" label="Preparing model…" />
          )}
        </div>
        <TimelineSlider start={t.range.start} end={t.range.end} today={t.today} value={date} onChange={setAsOf} taskCounts={taskCounts} meta={meta} />
      </div>
      <DetailsPanel
        code={code}
        asOf={detailDate}
        selected={[...selected]}
        selectedTask={selectedTask}
        elements={elements}
        statusOf={statusAt}
        meta={meta}
        onClose={clear}
      />
    </div>
  );
}

/**
 * The 4D viewer for one construction, embedded in a dashboard page.
 * Reads ?date=, ?task= and ?element= from the page URL and keeps them in sync.
 */
export default function Viewer4D({ code }: { code: string }) {
  const [client] = useState(makeQueryClient);
  // Fresh viewer options (levels hidden, colour mode) for every project.
  useEffect(() => () => useViewerStore.setState({ hiddenLevels: [], hovered: null, colorMode: "status", futureMode: "ghost" }), []);
  return (
    <QueryClientProvider client={client}>
      <div className="bim4d flex h-[78vh] min-h-[560px] flex-col overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-slate-800">
        <Suspense fallback={<Spinner className="flex-1" label="Loading 4D viewer…" />}>
          <ViewerPage code={code} />
        </Suspense>
      </div>
    </QueryClientProvider>
  );
}
