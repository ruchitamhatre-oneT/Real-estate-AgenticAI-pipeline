"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, Undo2 } from "lucide-react";
import { modelsApi } from "@/api/models.api";
import { errorMessage } from "@/api/errorCodes";
import { Button, Select } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import type { TimelineTask } from "@/types/status.types";

interface Props {
  code: string;
  globalIds: string[];
  tasks: TimelineTask[];
  currentCodes?: string[];
  isManual?: boolean;
}

/** Admin: assign schedule task(s) to the selected element(s) when the IFC has no / wrong TaskCode. */
export function AssignTaskControl({ code, globalIds, tasks, currentCodes = [], isManual }: Props) {
  const qc = useQueryClient();
  const [taskCode, setTaskCode] = useState(currentCodes[0] ?? "");
  const save = useMutation({
    mutationFn: (codes: string[]) => modelsApi.setLinks(code, globalIds, codes),
    onSuccess: (r, codes) => {
      toast.success(codes.length ? `Linked ${r.updated} element(s) to ${codes.join(", ")}` : `Reset ${r.updated} element(s) to IFC task codes`);
      qc.invalidateQueries({ queryKey: ["timeline", code] });
      qc.invalidateQueries({ queryKey: ["element", code] });
      qc.invalidateQueries({ queryKey: ["match-report", code] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
      <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
        <Link2 className="h-3.5 w-3.5" /> Assign task {globalIds.length > 1 ? `to ${globalIds.length} elements` : "to this element"}
      </div>
      <Select value={taskCode} onChange={(e) => setTaskCode(e.target.value)} className="w-full text-xs">
        <option value="">Select a task…</option>
        {tasks.map((t) => (
          <option key={t.task_code} value={t.task_code}>
            {t.task_code} · {t.task_name}
          </option>
        ))}
      </Select>
      <div className="flex gap-2">
        <Button size="sm" disabled={!taskCode} loading={save.isPending} onClick={() => save.mutate([taskCode])}>
          Assign
        </Button>
        {(isManual || globalIds.length > 1) && (
          <Button size="sm" variant="outline" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => save.mutate([])} disabled={save.isPending}>
            Reset to IFC code
          </Button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">Manual links replace the TaskCode from the IFC for these elements and are kept for new model versions.</p>
    </div>
  );
}
