"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  ["/overview", "Overview"],
  ["/executive", "Executive"],
  ["/pre-sales", "Pre-Sales"],
  ["/post-sales", "Post-Sales"],
  ["/projects", "Projects"],
];

export default function Shell({ children }) {
  const path = usePathname();
  const cls = (to) => (path === to ? "active" : "");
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
