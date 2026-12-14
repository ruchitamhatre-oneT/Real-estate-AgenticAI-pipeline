export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "4D BIM Dashboard";

/** Sub-path when the demo is not hosted at the domain root (e.g. "/4d-demo"). Must match next.config basePath. */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** Folder with the exported snapshot (public/demo-data). */
export const DATA_URL = `${BASE_PATH}/demo-data`;

/** The demo shows exactly one construction; the code is only used as a cache key. */
export const DEMO_CODE = "demo";
