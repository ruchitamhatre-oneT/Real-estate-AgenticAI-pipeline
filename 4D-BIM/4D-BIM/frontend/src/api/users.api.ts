import type { Role, User } from "@/types/auth.types";
import { api } from "./client";

export interface UserCreate {
  email: string;
  full_name: string;
  role: Role;
  password: string;
}

export interface UserUpdate {
  full_name?: string;
  role?: Role;
  is_active?: boolean;
  password?: string;
}

export const usersApi = {
  list: () => api<User[]>("/users"),
  create: (body: UserCreate) => api<User>("/users", { method: "POST", body }),
  update: (id: string, body: UserUpdate) => api<User>(`/users/${id}`, { method: "PATCH", body }),
};
