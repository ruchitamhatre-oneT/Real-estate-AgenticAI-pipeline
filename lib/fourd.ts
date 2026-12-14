// Which projects have a 4D model, and which 4D data belongs to each.
//
// Key = project_id from con_project_scorecard.
//   construction  = the `construction` column in the con_4d_* gold views (schedule, progress, status data)
//   modelVersion  = folder of the published model package (model.glb + elements.json)
//   stallDays / lateStartEnabled = the status rules the 4D engine used, shown in the viewer
//   weighting     = how task progress rolls up to project %. "cost" (planned cost) is what con_project_scorecard
//                   uses; "duration" is the 4D engine's own rule. Use "cost" when the project's schedule is also
//                   loaded into con_activities, so the project KPIs and the 4D section show the same numbers.
//
// P16 is the 4D BIM building (Duplex Residence - Block A). Its 16 tasks, progress and cost are loaded twice from
// the same source: as the 4D export (raw/construction/4d_*  -> con_4d_*, construction1) and as project P16
// (raw/construction/{projects,activities,cost_transactions,progress_monthly}/*_p16.csv -> con_project_scorecard).
export interface FourDModel {
  construction: string;
  name: string;
  location: string;
  modelVersion: number;
  stallDays: number;
  lateStartEnabled: boolean;
  weighting: "cost" | "duration";
}

export const FOURD_PROJECTS: Record<string, FourDModel> = {
  P16: {
    construction: "construction1",
    name: "Duplex Residence - Block A",
    location: "Pune, Maharashtra",
    modelVersion: 1,
    stallDays: 7,
    lateStartEnabled: true,
    weighting: "cost",
  },
};

/**
 * Where model packages are served from. Default: this app's public/models folder.
 * In production point it at S3/CloudFront, e.g. https://cdn.example.com/models (no trailing slash).
 */
export const FOURD_MODEL_BASE_URL = (process.env.NEXT_PUBLIC_FOURD_MODEL_BASE_URL || "/models").replace(/\/+$/, "");

export const fourdIds = (): string[] => Object.keys(FOURD_PROJECTS);

/** Look up a 4D model by its construction code. */
export function byConstruction(code: string): (FourDModel & { projectId: string }) | null {
  for (const [projectId, cfg] of Object.entries(FOURD_PROJECTS)) {
    if (cfg.construction === code) return { projectId, ...cfg };
  }
  return null;
}

/** <base>/<construction>/v<version>/<file>. A new model version goes into a new folder, so caches never go stale. */
export function modelUrl(cfg: FourDModel, file = "model.glb"): string {
  return `${FOURD_MODEL_BASE_URL}/${encodeURIComponent(cfg.construction)}/v${cfg.modelVersion}/${file}`;
}
