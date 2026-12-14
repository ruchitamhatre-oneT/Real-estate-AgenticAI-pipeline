"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { constructionsApi } from "@/api/constructions.api";
import { errorMessage } from "@/api/errorCodes";
import { Alert, Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { useConstruction, useUpdateConstruction } from "@/features/constructions/hooks/useConstructions";

export default function SettingsPage() {
  const { code } = useParams<{ code: string }>();
  const { data: c } = useConstruction(code);
  const update = useUpdateConstruction(code);
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", location: "", description: "", stall_days: 7, late_start_enabled: true, task_code_fallback: "none" as "none" | "tag", msp_task_code_field: "Text1" });

  useEffect(() => {
    if (c) setForm({ name: c.name, location: c.location, description: c.description, stall_days: c.stall_days, late_start_enabled: c.late_start_enabled, task_code_fallback: c.task_code_fallback, msp_task_code_field: c.msp_task_code_field });
  }, [c]);

  const archive = useMutation({
    mutationFn: () => (c?.status === "archived" ? constructionsApi.restore(code) : constructionsApi.archive(code)),
    onSuccess: (r) => {
      qc.setQueryData(["construction", code], r);
      qc.invalidateQueries({ queryKey: ["constructions"] });
      toast.success(r.status === "archived" ? "Construction archived" : "Construction restored");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    update.mutate(form, { onSuccess: () => toast.success("Settings saved") });
  };

  if (!c) return null;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-6">
      <Card title="Construction settings">
        <form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-2">
          {update.isError && (
            <div className="sm:col-span-2">
              <Alert kind="error">{errorMessage(update.error)}</Alert>
            </div>
          )}
          <Field label="Name">
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Location">
            <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Description">
              <Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
          </div>
          <Field label="Stalled after (days without % increase)">
            <Input type="number" min={1} max={90} value={form.stall_days} onChange={(e) => setForm({ ...form, stall_days: Number(e.target.value) })} />
          </Field>
          <Field label="Late start status" hint="0% after the planned start date">
            <Select value={form.late_start_enabled ? "on" : "off"} onChange={(e) => setForm({ ...form, late_start_enabled: e.target.value === "on" })} className="w-full">
              <option value="on">Show as “Late start”</option>
              <option value="off">Show as “In progress”</option>
            </Select>
          </Field>
          <Field label="TaskCode fallback" hint="Used for the next IFC upload when 4DBIM_Schedule.TaskCode is empty">
            <Select value={form.task_code_fallback} onChange={(e) => setForm({ ...form, task_code_fallback: e.target.value as "none" | "tag" })} className="w-full">
              <option value="none">None</option>
              <option value="tag">Element Tag (Revit Mark)</option>
            </Select>
          </Field>
          <Field label="MS Project task code field" hint="Custom field holding the task code (default Text1)">
            <Input value={form.msp_task_code_field} onChange={(e) => setForm({ ...form, msp_task_code_field: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" loading={update.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Card>
      <Card title={c.status === "archived" ? "Restore" : "Archive"}>
        <div className="flex items-center justify-between gap-4 p-5 text-sm text-slate-600">
          <p>{c.status === "archived" ? "Make this construction visible to viewers again." : "Hide this construction from viewers. Nothing is deleted."}</p>
          <Button variant={c.status === "archived" ? "outline" : "danger"} onClick={() => archive.mutate()} loading={archive.isPending}>
            {c.status === "archived" ? "Restore" : "Archive"}
          </Button>
        </div>
      </Card>
    </main>
  );
}
