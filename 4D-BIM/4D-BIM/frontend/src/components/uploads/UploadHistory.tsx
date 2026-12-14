"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { uploadsApi } from "@/api/uploads.api";
import { errorMessage } from "@/api/errorCodes";
import { Badge, Card, Table, Td, Th } from "@/components/ui";
import { fmtDateTime } from "@/lib/dates";
import { setQuery } from "@/lib/url";
import { cn } from "@/lib/cn";
import type { UploadKind } from "@/types/imports.types";

const TYPES: { key: UploadKind | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "progress", label: "Progress" },
  { key: "schedule", label: "Schedule" },
  { key: "ifc", label: "IFC model" },
];

function size(b: number) {
  return b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
}

/** Every uploaded file, versioned per type (v1, v2…), with uploader, time, result and the original file. */
export function UploadHistory({ code }: { code: string }) {
  const search = useSearchParams();
  const raw = search.get("type");
  const kind = (TYPES.some((t) => t.key === raw) ? raw : "all") as UploadKind | "all";
  const { data, error } = useQuery({
    queryKey: ["upload-history", code, kind],
    queryFn: () => uploadsApi.history(code, kind === "all" ? undefined : kind),
  });

  return (
    <Card
      title="Upload history (all versions)"
      actions={
        <div className="flex rounded-md border border-slate-200 p-0.5 text-xs">
          {TYPES.map((t) => (
            <button
              key={t.key}
              onClick={() => setQuery({ type: t.key === "all" ? null : t.key }, "push")}
              className={cn("rounded px-2 py-1", kind === t.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    >
      {error && <p className="p-4 text-sm text-red-600">{errorMessage(error)}</p>}
      <Table>
        <thead>
          <tr>
            <Th>Type</Th>
            <Th>Version</Th>
            <Th>File</Th>
            <Th>Uploaded</Th>
            <Th>By</Th>
            <Th>Result</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {data?.map((u) => (
            <tr key={u.id}>
              <Td>
                <Badge>{u.kind}</Badge>
              </Td>
              <Td className="font-semibold">v{u.version}</Td>
              <Td className="text-xs">
                <div>{u.original_name}</div>
                <div className="font-mono text-[10px] text-slate-400" title={`SHA-256 ${u.sha256}`}>
                  {size(u.size_bytes)} · {u.sha256.slice(0, 12)}
                </div>
              </Td>
              <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDateTime(u.created_at)}</Td>
              <Td className="text-xs">{u.uploaded_by || "-"}</Td>
              <Td className="text-xs text-slate-600">
                {u.result?.type === "model" && (
                  <span>
                    Model v{u.result.version_no} · <Badge color={u.result.status === "ready" ? "#22C55E" : u.result.status === "failed" ? "#EF4444" : "#3B82F6"}>{u.result.status}</Badge>
                    {u.result.is_active && <Badge color="#22C55E">active</Badge>} {u.result.element_count} elements
                  </span>
                )}
                {u.result?.type === "import" && (
                  <Link href={`/constructions/${code}/imports/${u.result.id}`} className="hover:underline">
                    <Badge color={u.result.status === "confirmed" ? "#22C55E" : u.result.status === "preview" ? "#3B82F6" : "#9CA3AF"}>{u.result.status}</Badge>{" "}
                    {u.result.applied
                      ? Object.entries(u.result.applied)
                          .filter(([, v]) => v)
                          .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
                          .join(", ") || "no changes"
                      : u.result.errors
                        ? `${u.result.errors} errors`
                        : "not applied"}
                  </Link>
                )}
                {!u.result && <span className="text-slate-400">not used</span>}
              </Td>
              <Td>
                <a href={uploadsApi.downloadUrl(u.id)} className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline" title="Download the original file">
                  <Download className="h-3.5 w-3.5" /> file
                </a>
              </Td>
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <Td colSpan={7} className="text-center text-sm text-slate-400">
                No uploads yet.
              </Td>
            </tr>
          )}
        </tbody>
      </Table>
    </Card>
  );
}
