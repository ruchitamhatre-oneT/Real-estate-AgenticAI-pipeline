import type { Upload, UploadKind, UploadTarget } from "@/types/imports.types";
import { api, refreshSession } from "./client";
import { ApiError } from "@/types/api.types";

function putWithProgress(target: UploadTarget, file: File, onProgress?: (pct: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    const sameOrigin = target.url.startsWith("/");
    xhr.withCredentials = sameOrigin;
    for (const [k, v] of Object.entries(target.headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(file);
  });
}

export interface UploadHistoryItem {
  id: string;
  kind: UploadKind;
  version: number;
  original_name: string;
  size_bytes: number;
  sha256: string;
  uploaded_by: string;
  created_at: string | null;
  result:
    | { type: "model"; id: string; version_no: number; status: string; is_active: boolean; element_count: number }
    | { type: "import"; id: string; status: string; format: string; applied: Record<string, number> | null; errors: number; confirmed_at: string | null }
    | null;
}

export const uploadsApi = {
  history: (code: string, kind?: UploadKind) => api<UploadHistoryItem[]>(`/constructions/${code}/uploads`, { query: { kind } }),
  downloadUrl: (id: string) => `/api/v1/uploads/${id}/download`,
};

/** create target → PUT bytes (local API or S3 presigned URL) → complete (server verifies type/size/checksum) */
export async function uploadFile(code: string, kind: UploadKind, file: File, onProgress?: (pct: number) => void): Promise<Upload> {
  const target = await api<UploadTarget>(`/constructions/${code}/uploads`, {
    method: "POST",
    body: { kind, filename: file.name, size_bytes: file.size, content_type: file.type || "application/octet-stream" },
  });
  let status = await putWithProgress(target, file, onProgress);
  if (status === 401 && (await refreshSession())) status = await putWithProgress(target, file, onProgress);
  if (status < 200 || status >= 300) {
    throw new ApiError(status, { code: status === 413 ? "FILE_TOO_LARGE" : "UPLOAD_FAILED", message: `Upload failed (HTTP ${status})` });
  }
  return api<Upload>(`/uploads/${target.upload.id}/complete`, { method: "POST" });
}
