"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, MousePointerClick, X } from "lucide-react";
import { useElementDetail, useTaskDetail, type ElementInfo } from "@/bim4d/features/viewer/hooks/useViewerData";
import { Spinner, StatusBadge } from "@/bim4d/components/ui";
import { TaskStateCard } from "./TaskStateCard";
import type { Status, StatusMeta } from "@/bim4d/types/status.types";
import type { StatusAt } from "@/bim4d/features/viewer/hooks/useViewerData";
import { STATUS_ORDER } from "@/bim4d/lib/status";
import { errorMessage } from "@/bim4d/api/errorCodes";

interface Props {
  code: string;
  asOf: string;
  selected: string[];
  selectedTask: string | null;
  elements: Map<string, ElementInfo>;
  statusOf: (gid: string) => StatusAt;
  meta: Record<Status, StatusMeta>;
  onClose: () => void;
}

function Properties({ props }: { props: Record<string, Record<string, unknown>> }) {
  const [open, setOpen] = useState<string | null>(null);
  const names = Object.keys(props).sort((a, b) => (a === "4DBIM_Schedule" ? -1 : b === "4DBIM_Schedule" ? 1 : a.localeCompare(b)));
  if (!names.length) return <p className="text-xs text-slate-400">No properties.</p>;
  return (
    <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
      {names.map((n) => (
        <div key={n}>
          <button onClick={() => setOpen(open === n ? null : n)} className="flex w-full items-center gap-1 px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50">
            {open === n ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {n}
            <span className="ml-auto text-slate-400">{Object.keys(props[n]).length}</span>
          </button>
          {open === n && (
            <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 px-3 pb-2 text-[11px]">
              {Object.entries(props[n]).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="truncate text-slate-500" title={k}>
                    {k}
                  </dt>
                  <dd className="break-words text-slate-800">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
    </div>
  );
}

interface ElementViewProps {
  code: string;
  gid: string;
  asOf: string;
  info?: ElementInfo;
  status: StatusAt;
  meta: Record<Status, StatusMeta>;
}

function ElementView({ code, gid, asOf, info, status, meta }: ElementViewProps) {
  const { data, isLoading, error, isFetching } = useElementDetail(code, gid, asOf);
  // Until the details arrive (or while switching elements), show what the timeline already says about it.
  const loadingOther = isFetching && data?.element.global_id !== gid;
  if (isLoading || loadingOther) {
    const m = meta[status.status];
    return (
      <div className="space-y-4 p-4">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{info?.cls.replace(/^Ifc/, "")}</div>
          <h3 className="break-words text-base font-semibold text-slate-900">{info?.name || gid}</h3>
          <div className="mt-2">
            <StatusBadge label={m.label} color={m.color} />
            {status.status !== "no_link" && <p className="mt-1 text-xs text-slate-500">{Math.round(status.pct)}% complete</p>}
          </div>
        </div>
        <Spinner className="py-6" label="Loading task details…" />
      </div>
    );
  }
  if (error || !data) return <p className="p-4 text-sm text-red-600">{errorMessage(error)}</p>;
  const e = data.element;
  return (
    <div className={`space-y-4 p-4 ${isFetching ? "opacity-70" : ""}`}>
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{e.ifc_class.replace(/^Ifc/, "")}</div>
        <h3 className="break-words text-base font-semibold text-slate-900">{e.name || e.type_name || e.global_id}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {e.level && <span>Floor: {e.level}</span>}
          {e.tag && <span>Tag: {e.tag}</span>}
        </div>
        <div className="mt-2">
          <StatusBadge label={data.status.label} color={data.status.color} />
          {data.status.text && <p className="mt-1 text-xs text-slate-500">{data.status.text}</p>}
        </div>
      </div>

      {data.tasks.map((t) => (
        <TaskStateCard key={t.task_code} task={t} state={t.state} history={t.history} />
      ))}

      {data.tasks.length === 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          {data.link.task_codes.length ? (
            <>
              TaskCode in IFC: <b>{data.link.task_codes.join(", ")}</b>, but no such task in the schedule.
            </>
          ) : (
            <>This element has no TaskCode in the IFC, so it is not linked to the schedule.</>
          )}
        </div>
      )}


      <div className="space-y-1 text-xs">
        <div className="flex justify-between text-slate-500">
          <span>Link source</span>
          <span className="font-medium text-slate-700">{data.link.source === "manual" ? "Assigned manually" : "TaskCode from IFC"}</span>
        </div>
        <div className="flex justify-between gap-2 text-slate-500">
          <span>GlobalId</span>
          <span className="select-all font-mono text-slate-700">{e.global_id}</span>
        </div>
        {e.type_name && (
          <div className="flex justify-between gap-2 text-slate-500">
            <span>Type</span>
            <span className="truncate text-right text-slate-700">{e.type_name}</span>
          </div>
        )}
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">IFC properties</h4>
        <Properties props={e.properties} />
      </div>
    </div>
  );
}

function TaskView({ code, taskCode, asOf }: { code: string; taskCode: string; asOf: string }) {
  const { data, isLoading, error } = useTaskDetail(code, taskCode, asOf);
  if (isLoading) return <Spinner className="py-10" label="Loading task…" />;
  if (error || !data) return <p className="p-4 text-sm text-red-600">{errorMessage(error)}</p>;
  return (
    <div className="space-y-3 p-4">
      <p className="text-xs text-slate-500">{data.global_ids.length} element(s) highlighted in 3D</p>
      <TaskStateCard task={data} state={data.state} history={data.history} />
    </div>
  );
}

function MultiView({ selected, elements, statusOf, meta }: Pick<Props, "selected" | "elements" | "statusOf" | "meta">) {
  const counts = new Map<Status, number>();
  const classes = new Map<string, number>();
  for (const gid of selected) {
    const s = statusOf(gid).status;
    counts.set(s, (counts.get(s) ?? 0) + 1);
    const c = elements.get(gid)?.cls ?? "?";
    classes.set(c, (classes.get(c) ?? 0) + 1);
  }
  return (
    <div className="space-y-4 p-4">
      <h3 className="text-base font-semibold">{selected.length} elements selected</h3>
      <div className="space-y-1">
        {STATUS_ORDER.filter((s) => counts.get(s)).map((s) => (
          <div key={s} className="flex items-center justify-between text-sm">
            <StatusBadge label={meta[s].label} color={meta[s].color} />
            <span className="tabular-nums">{counts.get(s)}</span>
          </div>
        ))}
      </div>
      <div className="text-xs text-slate-600">
        {[...classes.entries()].map(([c, n]) => (
          <span key={c} className="mr-2 inline-block">
            {c.replace(/^Ifc/, "")}: {n}
          </span>
        ))}
      </div>
      <p className="text-xs text-slate-400">Ctrl/Shift + click adds or removes elements. Click empty space to clear.</p>
    </div>
  );
}

export function DetailsPanel(props: Props) {
  const { selected, selectedTask, onClose } = props;
  let body: React.ReactNode;
  let title = "Details";
  if (selectedTask) {
    title = "Task";
    body = <TaskView code={props.code} taskCode={selectedTask} asOf={props.asOf} />;
  } else if (selected.length === 1) {
    title = "Element";
    body = (
      <ElementView
        code={props.code}
        gid={selected[0]}
        asOf={props.asOf}
        info={props.elements.get(selected[0])}
        status={props.statusOf(selected[0])}
        meta={props.meta}
      />
    );
  } else if (selected.length > 1) {
    title = "Selection";
    body = <MultiView {...props} />;
  } else {
    body = (
      <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-slate-500">
        <MousePointerClick className="h-8 w-8 text-slate-300" />
        Click a component in the 3D model, or a task in the list, to see its progress.
        <span className="text-xs text-slate-400">Double-click zooms to it. Ctrl/Shift + click selects several.</span>
      </div>
    );
  }
  return (
    <aside className="flex h-full w-[360px] shrink-0 flex-col border-l border-slate-200 bg-white">
      <div className="flex h-10 items-center justify-between border-b border-slate-100 px-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {(selected.length > 0 || selectedTask) && (
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="Clear selection">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="scroll-thin flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}
