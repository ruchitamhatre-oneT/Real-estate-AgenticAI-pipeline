export type UploadKind = "ifc" | "schedule" | "progress";

export interface Upload {
  id: string;
  kind: UploadKind;
  original_name: string;
  size_bytes: number;
  sha256: string;
  status: "pending" | "uploaded";
  created_at?: string;
}

export interface UploadTarget {
  upload: Upload;
  method: string;
  url: string;
  headers: Record<string, string>;
}

export interface RowIssue {
  row: number | null;
  column: string | null;
  message: string;
}

export interface ImportChange {
  action: "create" | "update" | "deactivate" | "insert";
  task_code: string;
  task_name?: string;
  report_date?: string;
  percent_complete?: number;
  fields?: Record<string, unknown>;
}

export interface ImportRecord {
  id: string;
  kind: "schedule" | "progress";
  format: "csv" | "msp_xml" | "p6_xer";
  status: "preview" | "confirmed" | "discarded" | "failed";
  counts: Record<string, number | Record<string, number>>;
  errors: RowIssue[];
  warnings: RowIssue[];
  changes: ImportChange[];
  upload_id: string;
  original_name: string | null;
  confirmed_at: string | null;
  created_at: string | null;
}

export interface ImportSummary {
  id: string;
  kind: "schedule" | "progress";
  format: string;
  status: string;
  counts: Record<string, number | Record<string, number>>;
  original_name: string | null;
  created_at: string | null;
  confirmed_at: string | null;
}
