import "server-only";

export function provider() {
  switch (process.env.AI_PROVIDER?.trim().toLowerCase() || "gemini") {
    case "gemini": return {
      name: "Google Gemini", key: "GEMINI_API_KEY", model: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    };
    case "openai": return {
      name: "OpenAI", key: "OPENAI_API_KEY", model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      baseURL: "https://api.openai.com/v1",
    };
    default: return null;
  }
}
