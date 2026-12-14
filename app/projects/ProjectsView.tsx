"use client";

import Link from "next/link";
import { useState } from "react";
import { byId, pct, sar } from "@/lib/format";
import { Card, ProgressBar, ProjectTable, StatusPill } from "@/components/ui";
import type { Row } from "@/lib/types";

export default function ProjectsView({ rows, fourd = [] }: { rows: Row[]; fourd?: string[] }) {
  const sorted = [...rows].sort(byId);
  const [q, setQ] = useState("");
  const [p, setP] = useState<Row | undefined>(sorted[0]);
  const filtered = sorted.filter((r) => r.project_name.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <h1>All Projects</h1>
      <div className="grid g-main" style={{ alignItems: "start" }}>
        <Card
          title="Projects Directory"
          right={<input className="search" placeholder="Search project..." value={q} onChange={(e) => setQ(e.target.value)} />}
        >
          <ProjectTable
            rows={filtered}
            onSelect={setP}
            selectedId={p?.project_id}
            fourd={fourd}
            extra={[{ key: "delay_days", label: "Delay (days)" }]}
          />
        </Card>

        {p && (
          <Card title={p.project_name} className="detail" right={<Link href={`/projects/${p.project_id}`} className="blue">Open project →</Link>}>
            <div style={{ color: "#8b95a8" }}>{p.city} · {p.project_type} · {p.status}</div>
            <dl>
              <dt>Health</dt><dd><StatusPill status={p.health_status} /></dd>
              <dt>Progress (planned {pct(p.planned_progress_pct)})</dt>
              <dd><ProgressBar value={p.actual_progress_pct} status={p.health_status} /></dd>
              <dt>Contract value</dt><dd>{sar(p.contract_value_sar)}</dd>
              <dt>Budget</dt><dd>{sar(p.budget_sar)} ({pct(p.budget_used_pct)} used)</dd>
              <dt>Actual cost</dt><dd>{sar(p.actual_cost_sar)}</dd>
              <dt>SPI / CPI</dt><dd>{p.spi} / {p.cpi}</dd>
              <dt>Planned end</dt><dd>{p.planned_end_date}</dd>
              <dt>Forecast end</dt><dd>{p.forecast_end_date} ({p.delay_days} days delay)</dd>
            </dl>
          </Card>
        )}
      </div>
    </>
  );
}
