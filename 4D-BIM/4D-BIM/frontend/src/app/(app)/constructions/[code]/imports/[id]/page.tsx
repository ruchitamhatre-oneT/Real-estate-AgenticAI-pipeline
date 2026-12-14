"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { importsApi } from "@/api/imports.api";
import { errorMessage } from "@/api/errorCodes";
import { Card, Spinner } from "@/components/ui";
import { ImportPreview } from "@/components/uploads/ImportPreview";

export default function ImportPage() {
  const { code, id } = useParams<{ code: string; id: string }>();
  const { data, isLoading, error } = useQuery({ queryKey: ["import", id], queryFn: () => importsApi.get(id) });
  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 p-6">
      <Link href={`/constructions/${code}/uploads`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ChevronLeft className="h-4 w-4" /> Uploads
      </Link>
      <Card title="Import preview">
        <div className="p-4">
          {isLoading && <Spinner label="Loading…" />}
          {error && <p className="text-sm text-red-600">{errorMessage(error)}</p>}
          {data && <ImportPreview imp={data} code={code} />}
          {data?.status === "confirmed" && (
            <Link href={`/constructions/${code}`} className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
              Open the 4D viewer →
            </Link>
          )}
        </div>
      </Card>
    </main>
  );
}
