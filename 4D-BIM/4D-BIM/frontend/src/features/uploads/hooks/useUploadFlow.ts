import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { uploadFile } from "@/api/uploads.api";
import { modelsApi } from "@/api/models.api";
import { importsApi } from "@/api/imports.api";
import { errorMessage } from "@/api/errorCodes";
import type { ImportRecord, UploadKind } from "@/types/imports.types";
import type { ModelVersion } from "@/types/constructions.types";

/** Upload a file and start the matching step: IFC → new model version, schedule/progress → import preview. */
export function useUploadFlow(code: string) {
  const qc = useQueryClient();
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: UploadKind, file: File): Promise<{ model?: ModelVersion; imp?: ImportRecord } | null> {
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      const up = await uploadFile(code, kind, file, setProgress);
      setProgress(100);
      qc.invalidateQueries({ queryKey: ["upload-history", code] });
      if (kind === "ifc") {
        const r = await modelsApi.create(code, up.id);
        qc.invalidateQueries({ queryKey: ["models", code] });
        qc.invalidateQueries({ queryKey: ["construction", code] });
        return { model: r.model };
      }
      const imp = await importsApi.create(code, kind, up.id);
      qc.setQueryData(["import", imp.id], imp);
      qc.invalidateQueries({ queryKey: ["imports", code] });
      return { imp };
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setBusy(false);
      setTimeout(() => setProgress(null), 800);
    }
  }

  return { run, progress, busy, error };
}
