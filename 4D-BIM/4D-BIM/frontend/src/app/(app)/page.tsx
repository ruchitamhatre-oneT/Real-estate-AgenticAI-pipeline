"use client";

import Link from "next/link";
import { Building2, MapPin, Plus } from "lucide-react";
import { Badge, Button, Card, Dot, EmptyState, ProgressBar, Spinner } from "@/components/ui";
import { useConstructions } from "@/features/constructions/hooks/useConstructions";
import { useIsAdmin } from "@/features/auth/hooks/useCurrentUser";
import { DEFAULT_STATUS_META, STATUS_ORDER } from "@/lib/status";
import { errorMessage } from "@/api/errorCodes";

const STATUS_STYLE: Record<string, string> = {
  ready: "bg-green-100 text-green-800",
  processing: "bg-blue-100 text-blue-800",
  draft: "bg-amber-100 text-amber-800",
  archived: "bg-slate-200 text-slate-600",
};

export default function ConstructionsPage() {
  const { data, isLoading, error } = useConstructions();
  const isAdmin = useIsAdmin();

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Constructions</h1>
          <p className="text-sm text-slate-500">Select a construction to see its 4D progress.</p>
        </div>
        {isAdmin && (
          <Link href="/constructions/new">
            <Button icon={<Plus className="h-4 w-4" />}>New construction</Button>
          </Link>
        )}
      </div>

      {isLoading && <Spinner className="py-20" label="Loading constructions…" />}
      {error && <p className="text-sm text-red-600">{errorMessage(error)}</p>}
      {data && data.length === 0 && (
        <Card>
          <EmptyState icon={<Building2 className="h-10 w-10" />} title="No constructions yet">
            {isAdmin ? "Create one and upload its IFC model and schedule." : "Ask an admin to add a construction."}
          </EmptyState>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.map((c) => {
          const s = c.summary;
          return (
            <Link key={c.id} href={`/constructions/${c.code}`} className="group">
              <Card className="h-full transition-shadow group-hover:shadow-md">
                <div className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold text-slate-900 group-hover:text-brand-700">{c.name}</h2>
                      <p className="text-xs text-slate-500">{c.code}</p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[c.status]}`}>{c.status}</span>
                  </div>
                  {c.location && (
                    <p className="flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5" /> {c.location}
                    </p>
                  )}
                  {s && s.task_count > 0 ? (
                    <>
                      <div>
                        <div className="mb-1 flex justify-between text-xs text-slate-600">
                          <span>
                            <b className="text-slate-900">{s.percent_complete}%</b> complete
                          </span>
                          <span>planned {s.planned_percent}%</span>
                        </div>
                        <ProgressBar value={s.percent_complete} planned={s.planned_percent} color={s.percent_complete + 5 < s.planned_percent ? "#F97316" : "#22C55E"} />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {STATUS_ORDER.filter((k) => (s.task_status_counts[k] ?? 0) > 0).map((k) => (
                          <Badge key={k} color={DEFAULT_STATUS_META[k].color}>
                            <Dot color={DEFAULT_STATUS_META[k].color} className="h-2 w-2" />
                            {s.task_status_counts[k]} {DEFAULT_STATUS_META[k].label.toLowerCase()}
                          </Badge>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">No schedule imported yet.</p>
                  )}
                  <p className="text-xs text-slate-400">
                    {c.active_model ? `Model v${c.active_model.version_no} · ${c.active_model.element_count} elements` : "No 3D model yet"}
                  </p>
                </div>
              </Card>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
