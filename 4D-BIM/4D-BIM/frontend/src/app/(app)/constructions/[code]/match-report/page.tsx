"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { statusApi } from "@/api/status.api";
import { errorMessage } from "@/api/errorCodes";
import { Badge, Card, Spinner, Stat, Table, Td, Th } from "@/components/ui";

export default function MatchReportPage() {
  const { code } = useParams<{ code: string }>();
  const { data, isLoading, error } = useQuery({ queryKey: ["match-report", code], queryFn: () => statusApi.matchReport(code) });
  if (isLoading) return <Spinner className="flex-1" label="Building match report…" />;
  if (error || !data) return <p className="p-6 text-sm text-red-600">{errorMessage(error)}</p>;
  const s = data.summary;
  const pct = s.elements_total ? Math.round((s.elements_linked / s.elements_total) * 100) : 0;

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 p-6">
      <div>
        <h1 className="text-lg font-semibold">Task linking (IFC TaskCode ↔ schedule)</h1>
        <p className="text-sm text-slate-500">
          Elements are linked when their <code className="rounded bg-slate-100 px-1">4DBIM_Schedule.TaskCode</code> equals a schedule <code className="rounded bg-slate-100 px-1">task_code</code>. Unlinked elements can be assigned in the 4D viewer (select → Assign task).
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Elements linked" value={`${s.elements_linked} / ${s.elements_total}`} sub={`${pct}% of 3D elements`} accent={pct > 90 ? "#16A34A" : "#EA580C"} />
        <Stat label="Unlinked elements" value={s.elements_unlinked} accent={s.elements_unlinked ? "#EA580C" : undefined} />
        <Stat label="Manual links" value={s.elements_manual} />
        <Stat label="Unknown codes" value={s.unknown_codes} sub="in IFC but not in schedule" accent={s.unknown_codes ? "#DC2626" : undefined} />
        <Stat label="Tasks without elements" value={`${s.tasks_without_elements} / ${s.tasks_total}`} />
      </div>

      {data.unknown_codes.length > 0 && (
        <Card title="Task codes in the IFC that are not in the schedule">
          <Table>
            <thead>
              <tr>
                <Th>Code in IFC</Th>
                <Th>Elements</Th>
                <Th>Did you mean</Th>
              </tr>
            </thead>
            <tbody>
              {data.unknown_codes.map((u) => (
                <tr key={u.code}>
                  <Td className="font-mono text-xs">{u.code}</Td>
                  <Td>{u.element_count}</Td>
                  <Td className="font-mono text-xs">{u.suggestion ?? "-"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Elements per task`}>
          <div className="max-h-[480px] overflow-y-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Task</Th>
                  <Th className="text-right">Elements</Th>
                </tr>
              </thead>
              <tbody>
                {data.tasks.map((t) => (
                  <tr key={t.task_code}>
                    <Td>
                      <Link href={`/constructions/${code}?task=${encodeURIComponent(t.task_code)}`} className="hover:underline">
                        <span className="font-mono text-xs text-slate-500">{t.task_code}</span> {t.task_name}
                      </Link>
                    </Td>
                    <Td className="text-right tabular-nums">{t.element_count ? t.element_count : <Badge color="#F97316">none</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
        <Card title={`Unlinked elements (${data.unlinked_elements.length})`}>
          <div className="max-h-[480px] overflow-y-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Element</Th>
                  <Th>Floor</Th>
                  <Th>Code in IFC</Th>
                </tr>
              </thead>
              <tbody>
                {data.unlinked_elements.map((e) => (
                  <tr key={e.global_id}>
                    <Td>
                      <Link href={`/constructions/${code}?element=${encodeURIComponent(e.global_id)}`} className="hover:underline">
                        <span className="text-xs text-slate-500">{e.ifc_class.replace(/^Ifc/, "")}</span> <span className="text-xs">{e.name}</span>
                      </Link>
                    </Td>
                    <Td className="text-xs">{e.level || "-"}</Td>
                    <Td className="font-mono text-xs">{e.codes.join(", ") || "-"}</Td>
                  </tr>
                ))}
                {data.unlinked_elements.length === 0 && (
                  <tr>
                    <Td colSpan={3} className="text-center text-sm text-green-700">
                      Every element is linked.
                    </Td>
                  </tr>
                )}
              </tbody>
            </Table>
          </div>
        </Card>
      </div>
    </main>
  );
}
