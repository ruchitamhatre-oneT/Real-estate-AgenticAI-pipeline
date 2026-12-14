// No hooks here, so these work in both server and client components.
import type { ReactNode } from "react";
import { STATUS_COLOR } from "@/lib/format";
import type { Feed, Row } from "@/lib/types";

export function Card({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || right) && (
        <div className="row">
          <h3 style={{ margin: 0 }}>{title}</h3>
          {right}
        </div>
      )}
      {children}
    </div>
  );
}

export function Kpi({ label, value, sub, tone = "" }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className={`value ${tone}`}>{value ?? "—"}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

const PILL: Record<string, string> = {
  "On Track": "ok", "At Risk": "warn", Delayed: "bad", "Off Track": "bad", Completed: "ok", "Ahead of plan": "ok", "Behind plan": "bad", "On plan": "na",
  "In Progress": "na", "Not Started": "na", Stalled: "warn", "Late Start": "warn",
  "In progress": "na", "Not started": "na", "Late start": "warn",
};
export function StatusPill({ status }: { status: string | null | undefined }) {
  return <span className={`pill ${(status && PILL[status]) || "na"}`}>{status ?? "N/A"}</span>;
}

export function ProgressBar({ value, status }: { value: number | null | undefined; status?: string }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="bar">
      <div className="track">
        <div className="fill" style={{ width: `${v}%`, background: (status && STATUS_COLOR[status]) || "#4f8cff" }} />
      </div>
      <span>{v.toFixed(1)}%</span>
    </div>
  );
}

export function FunnelBars({ stages }: { stages: { label: string; value: number; pct: number }[] }) {
  const shades = ["#4f8cff", "#5b93ff", "#7aa6ff", "#9bbcff", "#22c3a6"];
  return (
    <div>
      {stages.map((s, i) => (
        <div key={s.label} className="funnel-row">
          <span className="funnel-label">{s.label}</span>
          <div className="funnel-track">
            <div className="funnel-bar" style={{ width: `${Math.max(14, s.pct)}%`, background: shades[i] }} />
          </div>
          <strong>{s.value.toLocaleString("en-US")}</strong>
          <span className="funnel-pct">{s.pct.toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}

export function ErrorBox({ message }: { message: ReactNode }) {
  return <div className="error">{message}</div>;
}

export function ProjectTable({
  rows,
  onSelect,
  selectedId,
  extra = [],
  fourd = [],
}: {
  rows: Row[];
  onSelect?: (p: Row) => void;
  selectedId?: string;
  extra?: { key: string; label: string }[];
  fourd?: string[];
}) {
  return (
    <table>
      <thead>
        <tr>
          <th>ID</th><th>Project</th><th>Type</th><th>City</th><th>Progress</th><th>Status</th>
          {extra.map((e) => <th key={e.key}>{e.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr
            key={p.project_id}
            className={onSelect ? "click" : ""}
            style={selectedId === p.project_id ? { background: "#131c2e" } : undefined}
            onClick={onSelect ? () => onSelect(p) : undefined}
          >
            <td>{p.project_id}</td>
            <td>
              <strong>{p.project_name}</strong>{" "}
              {fourd.includes(p.project_id) && <span className="pill ok" title="Has a 4D model">4D</span>}
            </td>
            <td>{p.project_type}</td>
            <td>{p.city}</td>
            <td style={{ minWidth: 160 }}><ProgressBar value={p.actual_progress_pct} status={p.health_status} /></td>
            <td><StatusPill status={p.health_status} /></td>
            {extra.map((e) => <td key={e.key}>{p[e.key]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Shown where a gold view has not been created yet or failed to load. */
export function Pending({ title, feed }: { title: ReactNode; feed: Pick<Feed, "error"> }) {
  return (
    <Card title={title}>
      <div className="na-box">{feed.error || "No data."}</div>
    </Card>
  );
}

/** Marks dummy data. Pass the rows of the table. */
export function SampleBadge({ rows }: { rows: Row[] | null | undefined }) {
  if (!rows?.some((r) => r.data_origin === "dummy")) return null;
  return <span className="pill warn" title="Generated sample data, not from a source system">SAMPLE DATA</span>;
}
