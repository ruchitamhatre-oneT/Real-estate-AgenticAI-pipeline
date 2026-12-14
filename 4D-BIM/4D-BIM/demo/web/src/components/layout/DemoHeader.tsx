"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useConstruction } from "@/features/constructions/hooks/useConstructions";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/", label: "4D Viewer" },
  { href: "/schedule", label: "Schedule" },
  { href: "/dashboard", label: "Dashboard" },
];

function Tabs() {
  const path = usePathname();
  const date = useSearchParams().get("date");
  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <nav className="flex gap-1 text-sm">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={date ? `${t.href}?date=${date}` : t.href}
          className={cn("rounded-md px-3 py-1.5", isActive(t.href) ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export function DemoHeader() {
  const { data: c } = useConstruction();
  return (
    <header className="flex shrink-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 bg-white px-4 py-2">
        <div>
          <h1 className="text-sm font-semibold leading-tight">{c?.name ?? "Loading…"}</h1>
          <p className="text-xs leading-tight text-slate-500">
            {c ? `${c.code}${c.location ? ` · ${c.location}` : ""} · model v${c.active_model?.version_no ?? 1}` : "\u00a0"}
          </p>
        </div>
        <Suspense>
          <Tabs />
        </Suspense>
      </div>
    </header>
  );
}
