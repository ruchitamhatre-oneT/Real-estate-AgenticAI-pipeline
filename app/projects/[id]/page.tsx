import Link from "next/link";
import { notFound } from "next/navigation";
import { getView } from "@/lib/athena";
import { FOURD_PROJECTS } from "@/lib/fourd";
import { pct, sar } from "@/lib/format";
import { Card, ErrorBox, Kpi, StatusPill } from "@/components/ui";
import Construction4D from "@/components/Construction4D";
import { loaded } from "@/lib/types";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export const dynamic = "force-dynamic";

const round2 = (n: number) => Math.round(n * 100) / 100;

export default async function ProjectPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { view } = await searchParams;
  const link = FOURD_PROJECTS[id];

  // 4D views filtered to this project's model, loaded in parallel with the scorecard
  const f = link ? { construction: link.construction } : {};
  const fourdFeeds = link
    ? Promise.all([getView("con_4d_progress_kpi", f), getView("con_4d_task_status", f), getView("con_4d_level_progress", f)])
    : null;

  const sc = await getView("con_project_scorecard");
  if (sc.error || !sc.data) return <><h1>Project</h1><ErrorBox message={sc.error} /></>;
  const p = sc.data.find((r) => r.project_id === id);
  if (!p) notFound();

  const fourd = fourdFeeds ? loaded(...(await fourdFeeds)) : null;

  // Project % weighted by planned cost (earned value / planned value over total planned cost), the same rule as
  // con_project_scorecard, so the 4D section and the KPI cards above show the same numbers.
  const kpiRows =
    link?.weighting === "cost" && fourd?.rows
      ? fourd.rows[0].map((r) => {
          if (!r.planned_cost_total) return r;
          const actual = r.is_past && r.earned_value != null ? round2((100 * r.earned_value) / r.planned_cost_total) : r.actual_percent;
          const planned = r.planned_value != null ? round2((100 * r.planned_value) / r.planned_cost_total) : r.planned_percent;
          return { ...r, actual_percent: actual, planned_percent: planned, schedule_variance_pct: actual == null ? null : round2(actual - planned) };
        })
      : fourd?.rows?.[0];

  return (
    <>
      <div style={{ marginBottom: 6 }}><Link href="/projects" className="blue">← All projects</Link></div>
      <h1>
        {p.project_name} <StatusPill status={p.health_status} />
      </h1>
      <div style={{ color: "#8b95a8", marginBottom: 16 }}>
        {p.project_id} · {p.city} · {p.project_type} · {p.status}
      </div>

      <div className="grid g6">
        <Kpi label="Progress" value={pct(p.actual_progress_pct)} tone="blue" sub={`Planned ${pct(p.planned_progress_pct)}`} />
        <Kpi label="Contract Value" value={sar(p.contract_value_sar)} />
        <Kpi label="Budget Used" value={pct(p.budget_used_pct)} tone="amber" sub={`Actual cost ${sar(p.actual_cost_sar)}`} />
        <Kpi label="SPI" value={p.spi} tone={p.spi >= 1 ? "green" : "red"} />
        <Kpi label="CPI" value={p.cpi} tone={p.cpi >= 1 ? "green" : "red"} />
        <Kpi label="Delay" value={`${p.delay_days} d`} tone={p.delay_days > 0 ? "red" : "green"} sub={`Forecast end ${String(p.forecast_end_date).slice(0, 10)}`} />
      </div>

      {!link && (
        <Card title="4D Model">
          <div className="na-box">No 4D model is linked to this project yet.</div>
        </Card>
      )}
      {link && fourd && !fourd.rows && <ErrorBox message={fourd.error} />}
      {link && fourd?.rows && (
        <Construction4D
          construction={link.construction}
          kpi={kpiRows ?? fourd.rows[0]}
          tasks={fourd.rows[1].map(({ viewer_url: _unused, ...t }) => t)}
          levels={fourd.rows[2]}
          initialView={typeof view === "string" ? view : null}
        />
      )}
    </>
  );
}
