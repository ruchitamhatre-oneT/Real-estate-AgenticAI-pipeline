// Which projects have a 4D model, and which 4D data belongs to each.
//
// Key = project_id from con_project_scorecard.
//   construction  = the `construction` column in the con_4d_* gold views (schedule, progress, status data)
//   modelVersion  = folder of the published model package (model.glb + elements.json)
//   stallDays / lateStartEnabled = the status rules the 4D engine used, shown in the viewer
//
// TEMPORARY: P01 -> construction1 is a placeholder. construction1 is a sample duplex whose schedule is not
// P01's. docs/4D_INTEGRATION.md ("Connecting models to real projects") replaces this map with the
// gold view con_4d_models and uses the project id as the construction code.
export interface FourDModel {
  construction: string;
  name: string;
  location: string;
  modelVersion: number;
  stallDays: number;
  lateStartEnabled: boolean;
}

export const FOURD_PROJECTS: Record<string, FourDModel> = {
  P01: {
    construction: "construction1",
    name: "Duplex Residence - Block A",
    location: "Pune, Maharashtra",
    modelVersion: 1,
    stallDays: 7,
    lateStartEnabled: true,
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
