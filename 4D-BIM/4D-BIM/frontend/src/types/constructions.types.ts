import type { Status } from "./status.types";

export interface ConstructionSummary {
  as_of: string;
  task_count: number;
  task_status_counts: Partial<Record<Status, number>>;
  percent_complete: number;
  planned_percent: number;
}

export interface Construction {
  id: string;
  code: string;
  name: string;
  location: string;
  description: string;
  status: "draft" | "processing" | "ready" | "archived";
  stall_days: number;
  late_start_enabled: boolean;
  task_code_fallback: "none" | "tag";
  msp_task_code_field: string;
  active_model_version_id: string | null;
  active_model: { id: string; version_no: number; status: string; element_count: number } | null;
  summary?: ConstructionSummary;
  created_at?: string;
  updated_at?: string;
}

export interface ModelVersion {
  id: string;
  version_no: number;
  upload_id: string;
  status: "processing" | "ready" | "failed";
  ifc_schema: string | null;
  element_count: number;
  mesh_count: number;
  levels: { name: string; elevation: number }[] | null;
  diff: {
    previous_version_no: number;
    added: number;
    removed: number;
    kept: number;
    added_ids: string[];
    removed_ids: string[];
  } | null;
  error: string | null;
  processed_at: string | null;
  created_at: string | null;
  is_active: boolean;
  original_name: string | null;
}

export interface Job {
  id: string;
  type: string;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  error: string | null;
}
