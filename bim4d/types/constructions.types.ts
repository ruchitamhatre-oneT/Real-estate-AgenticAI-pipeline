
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
  created_at?: string;
  updated_at?: string;
}
