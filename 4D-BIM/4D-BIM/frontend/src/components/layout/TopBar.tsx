"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, LogOut, UserCircle2 } from "lucide-react";
import { useCurrentUser, useLogout } from "@/features/auth/hooks/useCurrentUser";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/cn";

export function TopBar() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  const path = usePathname();
  const links = [
    { href: "/", label: "Constructions", active: path === "/" || path.startsWith("/constructions") },
    ...(user?.role === "admin"
      ? [
          { href: "/admin/users", label: "Users", active: path.startsWith("/admin/users") },
          { href: "/admin/audit-log", label: "Audit log", active: path.startsWith("/admin/audit-log") },
        ]
      : []),
  ];
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-6 border-b border-slate-800 bg-slate-900 px-4 text-slate-100">
      <Link href="/" className="flex items-center gap-2 font-semibold">
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-600">
          <Building2 className="h-4 w-4" />
        </span>
        <span className="hidden sm:inline">{APP_NAME}</span>
      </Link>
      <nav className="flex items-center gap-1 text-sm">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className={cn("rounded-md px-3 py-1.5", l.active ? "bg-slate-800 text-white" : "text-slate-300 hover:text-white")}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-sm">
        {user && (
          <Link href="/account" className="flex items-center gap-2 text-slate-300 hover:text-white">
            <UserCircle2 className="h-5 w-5" />
            <span className="hidden md:inline">{user.full_name || user.email}</span>
            <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase", user.role === "admin" ? "bg-amber-400 text-amber-950" : "bg-slate-700 text-slate-200")}>
              {user.role}
            </span>
          </Link>
        )}
        <button onClick={() => logout.mutate()} className="flex items-center gap-1 rounded-md px-2 py-1 text-slate-300 hover:bg-slate-800 hover:text-white" title="Sign out">
          <LogOut className="h-4 w-4" />
          <span className="hidden md:inline">Sign out</span>
        </button>
      </div>
    </header>
  );
}
