export type Role = "admin" | "viewer";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  last_login_at?: string | null;
  created_at?: string | null;
}

export interface SessionInfo {
  user: User;
  access_expires_in: number;
}
