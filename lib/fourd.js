// Which projects have a 4D model, and which 4D export belongs to each.
//
// Key = project_id from con_project_scorecard. `construction` = the `construction` column in the
// con_4d_* gold views. Add one line per project when more models arrive, for example:
//   P04: { construction: "construction2" },
//
// Only one model exists today. P01 is a placeholder choice (the 4D model is a residential duplex),
// so change the key if the model belongs to another project.
export const FOURD_PROJECTS = {
  P01: { construction: "construction1" },
};

export const FOURD_VIEWER_URL = process.env.FOURD_VIEWER_URL || "https://4d-bim.netlify.app/";

export const has4D = (projectId) => projectId in FOURD_PROJECTS;
export const fourdIds = () => Object.keys(FOURD_PROJECTS);
