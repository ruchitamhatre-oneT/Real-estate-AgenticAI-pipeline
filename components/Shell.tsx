"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV: [string, string][] = [
  ["/overview", "Overview"],
  ["/executive", "Executive"],
  ["/pre-sales", "Pre-Sales"],
  ["/post-sales", "Post-Sales"],
  ["/projects", "Projects"],
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const cls = (to: string) => (path === to || path.startsWith(`${to}/`) ? "active" : "");
  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">▦</div>
          REAL ESTATE INTELLIGENCE
        </div>
        <nav className="topnav">
          {NAV.map(([to, label]) => (
            <Link key={to} href={to} className={cls(to)}>{label.toUpperCase()}</Link>
          ))}
        </nav>
      </header>
      <div className="layout">
        <aside className="sidebar">
          {NAV.map(([to, label]) => (
            <Link key={to} href={to} className={cls(to)}>{label}</Link>
          ))}
        </aside>
        <main className="content">{children}</main>
      </div>
    </>
  );
}
