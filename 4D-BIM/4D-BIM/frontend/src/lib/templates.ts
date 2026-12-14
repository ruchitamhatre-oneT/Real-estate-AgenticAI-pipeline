/** CSV templates offered for download (fixed column formats, see architecture.md §5). */
export const SCHEDULE_TEMPLATE = `task_code,task_name,wbs,planned_start,planned_end,planned_cost,contractor
T-L1-SLB,Level 1 slabs,3.1,2026-09-28,2026-10-09,55000,ABC Civil Works
T-L1-WAL,Level 1 walls,3.2,2026-10-12,2026-10-30,61000,XYZ Masonry
`;

export const PROGRESS_TEMPLATE = `task_code,report_date,percent_complete,actual_start,actual_end,actual_cost,remarks,reported_by
T-L1-SLB,2026-10-05,50,2026-09-29,,27000,Rebar fixing,site.engineer@example.com
T-L1-SLB,2026-10-14,100,2026-09-29,2026-10-14,57000,Slab cured,site.engineer@example.com
`;

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
