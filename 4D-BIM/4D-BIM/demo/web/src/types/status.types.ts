export type Status =
  | "completed"
  | "in_progress"
  | "delayed"
  | "stalled"
  | "late_start"
  | "not_started"
  | "no_link";

export interface StatusMeta {
  label: string;
  color: string;
}

export interface Segment {
  from: string;
  status: Status;
  pct: number;
}

export interface TaskBase {
  id: string;
  task_code: string;
  task_name: string;
  wbs: string;
  contractor: string;
  planned_start: string;
  planned_end: string;
  baseline_start: string;
  baseline_end: string;
  planned_cost: number | null;
  in_current_schedule: boolean;
}

export interface TimelineTask extends TaskBase {
  element_count: number;
  segments: Segment[];
}

export interface Timeline {
  today: string;
  range: { start: string; end: string };
  statuses: Record<Status, StatusMeta>;
  rules: { stall_days: number; late_start_enabled: boolean };
  tasks: TimelineTask[];
  groups: { task_codes: string[]; segments: Segment[] }[];
  levels: string[];
  classes: string[];
  /** [global_id, group index (-1 = no link), level index, class index, name] */
  elements: [string, number, number, number, string][];
}

export interface TaskState {
  status: Status;
  label: string;
  color: string;
  text: string;
  percent_complete: number;
  planned_percent: number;
  actual_start: string | null;
  actual_end: string | null;
  actual_cost: number | null;
  last_report_date: string | null;
  last_remarks: string;
  last_change_date: string | null;
  days_finish_variance: number | null;
  days_overdue: number | null;
  days_stalled: number | null;
  days_to_start: number | null;
  days_left: number | null;
  days_late_start: number | null;
}

export interface HistoryItem {
  report_date: string;
  percent_complete: number;
  actual_start: string | null;
  actual_end: string | null;
  actual_cost: number | null;
  remarks: string;
  reported_by: string;
  after_as_of: boolean;
  /** which uploaded file this report came from */
  source: { file: string; kind: string; version: number; imported_at: string | null } | null;
}

export interface TaskWithState extends TaskBase {
  element_count: number;
  state: TaskState;
}

export interface TaskDetail extends TaskBase {
  as_of: string;
  state: TaskState;
  history: HistoryItem[];
  global_ids: string[];
}

export interface ElementDetail {
  as_of: string;
  element: {
    global_id: string;
    ifc_class: string;
    name: string;
    type_name: string;
    level: string;
    tag: string;
    parent_global_id: string | null;
    ifc_task_codes: string[];
    properties: Record<string, Record<string, unknown>>;
  };
  link: { source: "ifc" | "manual"; task_codes: string[]; unknown_codes: string[] };
  status: { status: Status; label: string; color: string; percent_complete: number; text: string };
  tasks: (TaskBase & { state: TaskState; history: HistoryItem[] })[];
}

export interface Dashboard {
  as_of: string;
  statuses: Record<Status, StatusMeta>;
  kpis: {
    percent_complete: number;
    planned_percent: number;
    schedule_variance_pct: number;
    tasks_total: number;
    tasks_completed: number;
    tasks_delayed: number;
    tasks_stalled: number;
    tasks_late_start: number;
    planned_cost_total: number;
    planned_value: number;
    earned_value: number;
    actual_cost: number;
    spi: number | null;
    cpi: number | null;
    elements_total: number;
  };
  task_status_counts: Record<string, number>;
  element_status_counts: Record<string, number>;
  by_level: ({ level: string } & Record<string, number | string>)[];
  s_curve: { date: string; planned: number; actual: number | null }[];
  attention: TaskWithState[];
  upcoming: TaskWithState[];
}

export interface MatchReport {
  model_version_id: string | null;
  summary: {
    elements_total: number;
    elements_linked: number;
    elements_unlinked: number;
    elements_manual: number;
    tasks_total: number;
    tasks_with_elements: number;
    tasks_without_elements: number;
    unknown_codes: number;
  };
  unknown_codes: { code: string; element_count: number; global_ids: string[]; suggestion: string | null }[];
  unlinked_elements: { global_id: string; ifc_class: string; name: string; level: string; codes: string[]; source: string }[];
  tasks_without_elements: { task_code: string; task_name: string; in_current_schedule: boolean }[];
  tasks: { task_code: string; task_name: string; element_count: number }[];
}
