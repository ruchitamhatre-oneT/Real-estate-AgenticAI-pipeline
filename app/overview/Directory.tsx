"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { byId } from "@/lib/format";
import { Card, ProjectTable } from "@/components/ui";
import type { Row } from "@/lib/types";

export default function Directory({ rows, fourd = [] }: { rows: Row[]; fourd?: string[] }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  const filtered = rows.filter((r) => r.project_name.toLowerCase().includes(q.toLowerCase())).sort(byId);
  return (
    <Card
      title="Projects Directory"
      right={<input className="search" placeholder="Search project..." value={q} onChange={(e) => setQ(e.target.value)} />}
    >
      <ProjectTable rows={filtered} fourd={fourd} onSelect={(p) => router.push(`/projects/${p.project_id}`)} />
      <div style={{ color: "#8b95a8", fontSize: 12, marginTop: 10 }}>Click a project to open its page. Projects marked 4D include the 4D model.</div>
    </Card>
  );
}
