"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { setQuery } from "@/lib/url";
import { auditApi } from "@/api/audit.api";
import { errorMessage } from "@/api/errorCodes";
import { Button, Card, Spinner, Table, Td, Th } from "@/components/ui";
import { useIsAdmin } from "@/features/auth/hooks/useCurrentUser";
import { fmtDateTime } from "@/lib/dates";

const PAGE = 50;

export default function AuditLogPage() {
  return (
    <Suspense>
      <AuditLog />
    </Suspense>
  );
}

function AuditLog() {
  const isAdmin = useIsAdmin();
  const search = useSearchParams();
  const page = Math.max(1, Number(search.get("page")) || 1);
  const setPage = (fn: (p: number) => number) => setQuery({ page: fn(page) > 1 ? fn(page) : null }, "push");
  const { data, isLoading, error } = useQuery({
    queryKey: ["audit", page],
    queryFn: () => auditApi.list(page, PAGE),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });
  if (!isAdmin) return <p className="p-6 text-sm text-slate-600">Admins only.</p>;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));

  return (
    <main className="mx-auto w-full max-w-7xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">Audit log</h1>
      <Card>
        {isLoading && <Spinner className="py-8" />}
        {error && <p className="p-4 text-sm text-red-600">{errorMessage(error)}</p>}
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>User</Th>
              <Th>Action</Th>
              <Th>Entity</Th>
              <Th>Details</Th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDateTime(e.created_at)}</Td>
                <Td className="text-xs">{e.user_email || "system"}</Td>
                <Td className="font-mono text-xs">{e.action}</Td>
                <Td className="text-xs">
                  {e.entity} <span className="text-slate-400">{e.entity_id}</span>
                </Td>
                <Td className="max-w-md truncate text-xs text-slate-500" title={JSON.stringify(e.after ?? {})}>
                  {e.after ? JSON.stringify(e.after) : ""}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <div className="flex items-center justify-between border-t border-slate-100 p-3 text-sm text-slate-500">
          <span>
            Page {page} of {pages} · {data?.total ?? 0} entries
          </span>
          <div className="space-x-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      </Card>
    </main>
  );
}
