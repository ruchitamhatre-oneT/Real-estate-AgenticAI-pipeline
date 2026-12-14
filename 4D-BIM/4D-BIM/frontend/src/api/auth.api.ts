import type { SessionInfo, User } from "@/types/auth.types";
import { api } from "./client";

export const authApi = {
  login: (email: string, password: string) =>
    api<SessionInfo>("/auth/login", { method: "POST", body: { email, password } }),
  logout: () => api<{ logged_out: boolean }>("/auth/logout", { method: "POST" }),
  me: () => api<User>("/auth/me"),
  changePassword: (current_password: string, new_password: string) =>
    api<{ changed: boolean }>("/auth/change-password", { method: "POST", body: { current_password, new_password } }),
};
