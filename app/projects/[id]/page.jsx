import Link from "next/link";
import { notFound } from "next/navigation";
import { getView } from "@/lib/athena";
import { FOURD_PROJECTS, FOURD_VIEWER_URL } from "@/lib/fourd";
import { pct, sar } from "@/lib/format";
import { Card, ErrorBox, Kpi, StatusPill } from "@/components/ui";
import Construction4D from "@/components/Construction4D";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }) {
  const { id } = await params;
  const link = FOURD_PROJECTS[id];

  const [sc, kpi, tasks, levels] = await Promise.all([
    getView("con_project_scorecard"),
    link ? getView("con_4d_progress_kpi") : null,
    link ? getView("con_4d_task_status") : null,
    link ? getView("con_4d_level_progress") : null,
  ]);
  if (sc.error) return <><h1>Project</h1><ErrorBox message={sc.error} /></>;
  const p = sc.data.find((r) => r.project_id === id);
  if (!p) notFound();

  const fourdError = link && [kpi, tasks, levels].find((r) => r.error)?.error;
  const forThisModel = (r) => r.construction === link?.construction;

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
      {link && fourdError && <ErrorBox message={fourdError} />}
      {link && !fourdError && (
        <Construction4D
          kpi={kpi.data.filter(forThisModel)}
          tasks={tasks.data.filter(forThisModel)}
          levels={levels.data.filter(forThisModel)}
          viewerUrl={FOURD_VIEWER_URL}
        />
      )}
    </>
  );
}
