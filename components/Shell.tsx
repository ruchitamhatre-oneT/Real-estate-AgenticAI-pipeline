"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ChatPanel from "./ChatPanel";
import { LogOut } from "lucide-react";

const NAV: [string, string][] = [
  ["/overview", "Overview"],
  ["/executive", "Executive"],
  ["/pre-sales", "Pre-Sales"],
  ["/post-sales", "Post-Sales"],
  ["/projects", "Projects"],
];

export default function Shell({ children, providerName }: { children: ReactNode; providerName: string }) {
  const path = usePathname();
  if (path === "/login") return children;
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
        <div className="session-tools">
          <ChatPanel key={path} path={path} providerName={providerName} />
          <form method="post" action="/api/session">
            <button className="chat-icon" title="Sign out" aria-label="Sign out" name="action" value="logout"><LogOut size={18}/></button>
          </form>
        </div>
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
