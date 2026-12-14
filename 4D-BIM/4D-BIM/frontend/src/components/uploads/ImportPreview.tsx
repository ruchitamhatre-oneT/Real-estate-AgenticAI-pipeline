"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, XCircle } from "lucide-react";
import { importsApi } from "@/api/imports.api";
import { errorMessage } from "@/api/errorCodes";
import { Alert, Badge, Button, Table, Td, Th } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import type { ImportRecord, RowIssue } from "@/types/imports.types";

const COUNT_LABELS: Record<string, string> = {
  rows: "Rows read",
  tasks_create: "Tasks to create",
  tasks_update: "Tasks to update",
  tasks_unchanged: "Tasks unchanged",
  tasks_deactivate: "Tasks not in file",
  progress_insert: "Progress reports to add",
  progress_update: "Progress reports to correct",
  progress_unchanged: "Progress reports unchanged",
  errors: "Errors",
  warnings: "Warnings",
};

const ACTION_COLOR: Record<string, string> = { create: "#22C55E", insert: "#22C55E", update: "#3B82F6", deactivate: "#F97316" };

function Issues({ items, kind }: { items: RowIssue[]; kind: "error" | "warning" }) {
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <h4 className={`flex items-center gap-1 text-sm font-semibold ${kind === "error" ? "text-red-700" : "text-amber-700"}`}>
        {kind === "error" ? <XCircle className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
        {items.length} {kind === "error" ? "error(s) – nothing will be saved until these are fixed" : "warning(s)"}
      </h4>
      <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200">
        <Table>
          <thead>
            <tr>
              <Th className="w-16">Row</Th>
              <Th className="w-36">Column</Th>
              <Th>Message</Th>
            </tr>
          </thead>
          <tbody>
            {items.map((e, i) => (
              <tr key={i}>
                <Td className="tabular-nums">{e.row ?? "-"}</Td>
                <Td className="font-mono text-xs">{e.column ?? "-"}</Td>
                <Td>{e.message}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}

function fieldText(fields?: Record<string, unknown>) {
  if (!fields) return "";
  return Object.entries(fields)
    .map(([k, v]) => {
      if (v && typeof v === "object" && "from" in v) {
        const d = v as { from: unknown; to: unknown };
        return `${k}: ${d.from ?? "∅"} → ${d.to ?? "∅"}`;
      }
      return `${k}: ${String(v)}`;
    })
    .join(" · ");
}

export function ImportPreview({ imp, code, onDone }: { imp: ImportRecord; code: string; onDone?: (imp: ImportRecord) => void }) {
  const qc = useQueryClient();
  const refresh = (r: ImportRecord) => {
    qc.setQueryData(["import", imp.id], r);
    qc.invalidateQueries({ queryKey: ["imports", code] });
    qc.invalidateQueries({ queryKey: ["upload-history", code] });
    qc.invalidateQueries({ queryKey: ["timeline", code] });
    qc.invalidateQueries({ queryKey: ["construction", code] });
    qc.invalidateQueries({ queryKey: ["constructions"] });
    qc.invalidateQueries({ queryKey: ["match-report", code] });
    onDone?.(r);
  };
  const confirm = useMutation({
    mutationFn: () => importsApi.confirm(imp.id),
    onSuccess: (r) => {
      toast.success(`${r.kind === "schedule" ? "Schedule" : "Progress"} applied`);
      refresh(r);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const discard = useMutation({
    mutationFn: () => importsApi.discard(imp.id),
    onSuccess: (r) => refresh(r),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const counts = Object.entries(imp.counts).filter(([k, v]) => typeof v === "number" && COUNT_LABELS[k]);
  const applied = imp.counts.applied as Record<string, number> | undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge>{imp.kind}</Badge>
        <Badge>{imp.format.replace("_", " ")}</Badge>
        <span className="text-slate-600">{imp.original_name}</span>
        <Badge color={imp.status === "confirmed" ? "#22C55E" : imp.status === "preview" ? "#3B82F6" : "#9CA3AF"}>{imp.status}</Badge>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {counts.map(([k, v]) => (
          <div key={k} className="rounded-md border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">{COUNT_LABELS[k]}</div>
            <div className={`text-lg font-semibold ${k === "errors" && Number(v) > 0 ? "text-red-600" : ""}`}>{String(v)}</div>
          </div>
        ))}
      </div>

      {imp.status === "confirmed" && applied && (
        <Alert kind="success">
          <CheckCircle2 className="mr-1 inline h-4 w-4" /> Applied:{" "}
          {Object.entries(applied)
            .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
            .join(", ")}
        </Alert>
      )}

      <Issues items={imp.errors} kind="error" />
      <Issues items={imp.warnings} kind="warning" />

      {imp.changes.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-slate-700">Changes {imp.status === "preview" ? "that will be applied" : ""}</h4>
          <div className="max-h-80 overflow-y-auto rounded-md border border-slate-200">
            <Table>
              <thead>
                <tr>
                  <Th className="w-24">Action</Th>
                  <Th className="w-32">Task</Th>
                  <Th>Details</Th>
                </tr>
              </thead>
              <tbody>
                {imp.changes.map((ch, i) => (
                  <tr key={i}>
                    <Td>
                      <Badge color={ACTION_COLOR[ch.action]}>{ch.action}</Badge>
                    </Td>
                    <Td className="font-mono text-xs">{ch.task_code}</Td>
                    <Td className="text-xs text-slate-600">
                      {ch.task_name && <span className="mr-2 text-slate-800">{ch.task_name}</span>}
                      {ch.report_date && <span className="mr-2">{ch.report_date}: {ch.percent_complete}%</span>}
                      {fieldText(ch.fields)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {imp.status === "preview" && (
          <>
            <Button onClick={() => confirm.mutate()} loading={confirm.isPending} disabled={imp.errors.length > 0}>
              Apply changes
            </Button>
            <Button variant="outline" onClick={() => discard.mutate()} loading={discard.isPending}>
              Discard
            </Button>
          </>
        )}
        {(imp.errors.length > 0 || imp.warnings.length > 0) && (
          <a href={importsApi.errorsCsvUrl(imp.id)} className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline">
            <Download className="h-4 w-4" /> Download issues (CSV)
          </a>
        )}
      </div>
    </div>
  );
}
