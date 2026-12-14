"use client";

import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, CalendarRange, Download, TrendingUp } from "lucide-react";
import { modelsApi } from "@/api/models.api";
import { errorMessage } from "@/api/errorCodes";
import { Alert, Badge, Button, Card, Table, Td, Th } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { FileDrop } from "@/components/uploads/FileDrop";
import { UploadHistory } from "@/components/uploads/UploadHistory";
import { useUploadFlow } from "@/features/uploads/hooks/useUploadFlow";
import { fmtDateTime } from "@/lib/dates";
import { PROGRESS_TEMPLATE, SCHEDULE_TEMPLATE, downloadText } from "@/lib/templates";
import type { UploadKind } from "@/types/imports.types";

const MV_COLOR: Record<string, string> = { ready: "#22C55E", processing: "#3B82F6", failed: "#EF4444" };

function UploadCard({ code, kind, title, icon, accept, hint, template }: { code: string; kind: UploadKind; title: string; icon: React.ReactNode; accept: string; hint: string; template?: () => void }) {
  const flow = useUploadFlow(code);
  const router = useRouter();
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {icon} {title}
        </span>
      }
      actions={
        template && (
          <button onClick={template} className="flex items-center gap-1 text-xs text-brand-700 hover:underline">
            <Download className="h-3.5 w-3.5" /> CSV template
          </button>
        )
      }
    >
      <div className="space-y-2 p-4">
        <FileDrop
          accept={accept}
          label="Drop a file here or click to choose"
          hint={hint}
          disabled={flow.busy}
          progress={flow.progress}
          onFile={async (f) => {
            const r = await flow.run(kind, f);
            if (r?.model) toast.success(`Model v${r.model.version_no} uploaded – processing started`);
            if (r?.imp) router.push(`/constructions/${code}/imports/${r.imp.id}`);
          }}
        />
        {flow.error && <Alert kind="error">{flow.error}</Alert>}
      </div>
    </Card>
  );
}

export default function UploadsPage() {
  const { code } = useParams<{ code: string }>();
  const qc = useQueryClient();
  const models = useQuery({
    queryKey: ["models", code],
    queryFn: () => modelsApi.list(code),
    refetchInterval: (q) => (q.state.data?.some((m) => m.status === "processing") ? 3000 : false),
  });
  const activate = useMutation({
    mutationFn: (id: string) => modelsApi.activate(id),
    onSuccess: () => {
      toast.success("Model version activated");
      qc.invalidateQueries({ queryKey: ["models", code] });
      qc.invalidateQueries({ queryKey: ["construction", code] });
      qc.invalidateQueries({ queryKey: ["timeline", code] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 p-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <UploadCard code={code} kind="ifc" title="3D model (IFC)" icon={<Box className="h-4 w-4" />} accept=".ifc" hint="IFC2X3 / IFC4 with 4DBIM_Schedule.TaskCode on elements. Creates a new model version." />
        <UploadCard
          code={code}
          kind="schedule"
          title="Schedule"
          icon={<CalendarRange className="h-4 w-4" />}
          accept=".csv,.xml,.xer"
          hint="Full task list: CSV, MS Project XML or Primavera XER. Existing tasks are updated, new ones created."
          template={() => downloadText("schedule_template.csv", SCHEDULE_TEMPLATE)}
        />
        <UploadCard
          code={code}
          kind="progress"
          title="Progress"
          icon={<TrendingUp className="h-4 w-4" />}
          accept=".csv"
          hint="% complete per task and report date. History is kept; same date = correction."
          template={() => downloadText("progress_template.csv", PROGRESS_TEMPLATE)}
        />
      </div>

      <Card title="Model versions">
        {models.error && <p className="p-4 text-sm text-red-600">{errorMessage(models.error)}</p>}
        <Table>
          <thead>
            <tr>
              <Th>Version</Th>
              <Th>File</Th>
              <Th>Status</Th>
              <Th>Elements</Th>
              <Th>Changes vs previous</Th>
              <Th>Uploaded</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {models.data?.map((m) => (
              <tr key={m.id}>
                <Td className="font-semibold">
                  v{m.version_no} {m.is_active && <Badge color="#22C55E">active</Badge>}
                </Td>
                <Td className="text-xs">{m.original_name}</Td>
                <Td>
                  <Badge color={MV_COLOR[m.status]}>{m.status}</Badge>
                  {m.error && <p className="mt-1 max-w-xs text-xs text-red-600">{m.error}</p>}
                </Td>
                <Td className="tabular-nums">
                  {m.element_count} {m.ifc_schema && <span className="text-xs text-slate-400">({m.ifc_schema})</span>}
                </Td>
                <Td className="text-xs text-slate-600">{m.diff ? `+${m.diff.added} / −${m.diff.removed} / ${m.diff.kept} kept` : "-"}</Td>
                <Td className="text-xs text-slate-500">{fmtDateTime(m.created_at)}</Td>
                <Td>
                  {!m.is_active && m.status === "ready" && (
                    <Button size="sm" variant="outline" onClick={() => activate.mutate(m.id)} loading={activate.isPending && activate.variables === m.id}>
                      Activate
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
            {models.data?.length === 0 && (
              <tr>
                <Td colSpan={7} className="text-center text-sm text-slate-400">
                  No model uploaded yet.
                </Td>
              </tr>
            )}
          </tbody>
        </Table>
      </Card>

      <UploadHistory code={code} />
    </main>
  );
}
