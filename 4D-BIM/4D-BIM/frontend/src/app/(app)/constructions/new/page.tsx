"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Alert, Button, Card, Field, Input, Spinner, Textarea } from "@/components/ui";
import { FileDrop } from "@/components/uploads/FileDrop";
import { ImportPreview } from "@/components/uploads/ImportPreview";
import { useConstruction, useCreateConstruction } from "@/features/constructions/hooks/useConstructions";
import { useUploadFlow } from "@/features/uploads/hooks/useUploadFlow";
import { useIsAdmin } from "@/features/auth/hooks/useCurrentUser";
import { importsApi } from "@/api/imports.api";
import { errorMessage } from "@/api/errorCodes";
import { PROGRESS_TEMPLATE, SCHEDULE_TEMPLATE, downloadText } from "@/lib/templates";
import { cn } from "@/lib/cn";

const STEPS = ["Details", "3D model (IFC)", "Schedule", "Progress (optional)"];

function Steps({ current }: { current: number }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-2">
      {STEPS.map((s, i) => (
        <li key={s} className={cn("flex items-center gap-2 rounded-full px-3 py-1 text-sm", i === current ? "bg-slate-900 text-white" : i < current ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-500")}>
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-xs">{i < current ? <Check className="h-3 w-3" /> : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}

function useImport(id: string | null) {
  return useQuery({ queryKey: ["import", id], queryFn: () => importsApi.get(id as string), enabled: !!id });
}

/**
 * Wizard state lives in the URL: ?code=…&step=…&schedule=<import id>&progress=<import id>.
 * Each step is a new history entry (Back goes to the previous step) and a refresh restores the page.
 */
function Wizard() {
  const router = useRouter();
  const search = useSearchParams();
  const isAdmin = useIsAdmin();
  const create = useCreateConstruction();

  const code = search.get("code");
  const step = code ? Math.min(3, Math.max(1, Number(search.get("step")) || 1)) : 0;
  const scheduleId = search.get("schedule");
  const progressId = search.get("progress");
  const construction = useConstruction(code ?? "");
  const schedule = useImport(scheduleId);
  const progress = useImport(progressId);
  const flow = useUploadFlow(code ?? "");
  const [form, setForm] = useState({ code: "", name: "", location: "", description: "", stall_days: 7 });

  const go = (params: Record<string, string | number | null>, replace = false) => {
    const qs = new URLSearchParams(search.toString());
    for (const [k, v] of Object.entries(params)) {
      if (v === null || v === "") qs.delete(k);
      else qs.set(k, String(v));
    }
    const url = `/constructions/new?${qs.toString()}`;
    if (replace) router.replace(url);
    else router.push(url);
  };

  if (!isAdmin) return <p className="p-6 text-sm text-slate-600">Only admins can create constructions.</p>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ ...form, code: form.code.trim().toLowerCase() }, { onSuccess: (r) => go({ code: r.code, step: 1 }) });
  };

  const c = construction.data;
  if (code && construction.isLoading) return <Spinner className="py-20" label="Loading…" />;
  if (code && construction.error) return <p className="p-6 text-sm text-red-600">{errorMessage(construction.error)}</p>;

  return (
    <main className="mx-auto w-full max-w-4xl p-6">
      <h1 className="mb-1 text-xl font-semibold">New construction</h1>
      {c && <p className="mb-4 text-sm text-slate-500">{c.name} ({c.code})</p>}
      <Steps current={step} />

      {step === 0 && (
        <Card>
          <form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-2">
            {create.isError && (
              <div className="sm:col-span-2">
                <Alert kind="error">{errorMessage(create.error)}</Alert>
              </div>
            )}
            <Field label="Code" hint="Folder name in storage, e.g. construction2 (lowercase, cannot change later)">
              <Input required pattern="[a-z0-9][a-z0-9_\-]{1,49}" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toLowerCase() })} placeholder="construction2" />
            </Field>
            <Field label="Name">
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Tower A" />
            </Field>
            <Field label="Location">
              <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Pune, Maharashtra" />
            </Field>
            <Field label="Stalled after (days without progress)">
              <Input type="number" min={1} max={90} value={form.stall_days} onChange={(e) => setForm({ ...form, stall_days: Number(e.target.value) })} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Description">
                <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" loading={create.isPending}>
                Create and continue
              </Button>
            </div>
          </form>
        </Card>
      )}

      {step === 1 && c && (
        <Card title="Upload the IFC model (required)">
          <div className="space-y-3 p-5">
            {c.active_model || c.status === "processing" ? (
              <Alert kind="success">
                A model is already uploaded ({c.status === "processing" ? "processing" : `v${c.active_model?.version_no}`}).{" "}
                <button className="font-medium underline" onClick={() => go({ step: 2 })}>
                  Continue to schedule
                </button>{" "}
                or upload a new file below.
              </Alert>
            ) : null}
            <p className="text-sm text-slate-600">
              Every element should carry its schedule task code in the property <code className="rounded bg-slate-100 px-1">4DBIM_Schedule.TaskCode</code>. Processing runs in the background.
            </p>
            <FileDrop
              accept=".ifc"
              label="Drop the .ifc file here or click to choose"
              disabled={flow.busy}
              progress={flow.progress}
              onFile={async (f) => {
                const r = await flow.run("ifc", f);
                if (r?.model) go({ step: 2 });
              }}
            />
            {flow.error && <Alert kind="error">{flow.error}</Alert>}
          </div>
        </Card>
      )}

      {step === 2 && c && (
        <Card
          title="Upload the schedule (required)"
          actions={
            <button onClick={() => downloadText("schedule_template.csv", SCHEDULE_TEMPLATE)} className="text-xs text-brand-700 hover:underline">
              CSV template
            </button>
          }
        >
          <div className="space-y-3 p-5">
            {c.status === "processing" && <Alert kind="info">The IFC model is processing in the background.</Alert>}
            {schedule.data && schedule.data.status !== "discarded" ? (
              <ImportPreview
                imp={schedule.data}
                code={c.code}
                onDone={(r) => {
                  if (r.status === "confirmed") go({ step: 3 });
                  if (r.status === "discarded") go({ schedule: null }, true);
                }}
              />
            ) : (
              <FileDrop
                accept=".csv,.xml,.xer"
                label="Drop schedule.csv / MS Project .xml / Primavera .xer"
                hint="Columns: task_code, task_name, planned_start, planned_end [, wbs, planned_cost, contractor]"
                disabled={flow.busy}
                progress={flow.progress}
                onFile={async (f) => {
                  const r = await flow.run("schedule", f);
                  if (r?.imp) go({ schedule: r.imp.id }, true);
                }}
              />
            )}
            {schedule.data?.status === "confirmed" && (
              <Button onClick={() => go({ step: 3 })}>Continue to progress</Button>
            )}
            {flow.error && <Alert kind="error">{flow.error}</Alert>}
          </div>
        </Card>
      )}

      {step === 3 && c && (
        <Card
          title="Upload progress (optional)"
          actions={
            <button onClick={() => downloadText("progress_template.csv", PROGRESS_TEMPLATE)} className="text-xs text-brand-700 hover:underline">
              CSV template
            </button>
          }
        >
          <div className="space-y-3 p-5">
            {progress.data && progress.data.status !== "discarded" ? (
              <ImportPreview imp={progress.data} code={c.code} onDone={(r) => r.status === "discarded" && go({ progress: null }, true)} />
            ) : (
              <FileDrop
                accept=".csv"
                label="Drop progress.csv"
                hint="Columns: task_code, report_date, percent_complete [, actual_start, actual_end, actual_cost, remarks, reported_by]"
                disabled={flow.busy}
                progress={flow.progress}
                onFile={async (f) => {
                  const r = await flow.run("progress", f);
                  if (r?.imp) go({ progress: r.imp.id }, true);
                }}
              />
            )}
            {flow.error && <Alert kind="error">{flow.error}</Alert>}
            <div className="flex gap-2 pt-2">
              <Button onClick={() => router.push(`/constructions/${c.code}`)}>{progress.data?.status === "confirmed" ? "Open 4D viewer" : "Skip and open 4D viewer"}</Button>
            </div>
          </div>
        </Card>
      )}
    </main>
  );
}

export default function NewConstructionPage() {
  return (
    <Suspense>
      <Wizard />
    </Suspense>
  );
}
