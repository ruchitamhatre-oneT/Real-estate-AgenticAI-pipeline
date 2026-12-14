"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ChevronLeft, Loader2 } from "lucide-react";
import { useConstruction } from "@/features/constructions/hooks/useConstructions";
import { useIsAdmin } from "@/features/auth/hooks/useCurrentUser";
import { Spinner } from "@/components/ui";
import { errorMessage } from "@/api/errorCodes";
import { cn } from "@/lib/cn";

export default function ConstructionLayout({ children }: { children: ReactNode }) {
  const { code } = useParams<{ code: string }>();
  const path = usePathname();
  const isAdmin = useIsAdmin();
  const { data: c, isLoading, error } = useConstruction(code);

  if (isLoading) return <Spinner className="flex-1" label="Loading construction…" />;
  if (error || !c) return <p className="p-6 text-sm text-red-600">{errorMessage(error)}</p>;

  const base = `/constructions/${code}`;
  const tabs = [
    { href: base, label: "4D Viewer" },
    { href: `${base}/tasks`, label: "Schedule" },
    { href: `${base}/dashboard`, label: "Dashboard" },
    ...(isAdmin
      ? [
          { href: `${base}/uploads`, label: "Uploads" },
          { href: `${base}/match-report`, label: "Task linking" },
          { href: `${base}/settings`, label: "Settings" },
        ]
      : []),
  ];
  const isActive = (href: string) => (href === base ? path === base : path.startsWith(href));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-4 py-2">
        <div className="flex items-center gap-2">
          <Link href="/" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="All constructions">
            <ChevronLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-sm font-semibold leading-tight">{c.name}</h1>
            <p className="text-xs leading-tight text-slate-500">
              {c.code}
              {c.location ? ` · ${c.location}` : ""}
              {c.active_model ? ` · model v${c.active_model.version_no}` : ""}
            </p>
          </div>
          {c.status === "processing" && (
            <span className="ml-2 flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
              <Loader2 className="h-3 w-3 animate-spin" /> processing model
            </span>
          )}
          {c.status === "draft" && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">setup incomplete</span>}
          {c.status === "archived" && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">archived</span>}
        </div>
        <nav className="flex gap-1 text-sm">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className={cn("rounded-md px-3 py-1.5", isActive(t.href) ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
