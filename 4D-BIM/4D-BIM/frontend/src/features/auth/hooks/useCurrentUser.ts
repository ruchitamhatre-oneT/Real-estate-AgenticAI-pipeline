import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authApi } from "@/api/auth.api";

export function useCurrentUser() {
  return useQuery({ queryKey: ["me"], queryFn: authApi.me, staleTime: 5 * 60_000, retry: false });
}

export function useIsAdmin() {
  const { data } = useCurrentUser();
  return data?.role === "admin";
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) => authApi.login(email, password),
    onSuccess: (s) => {
      qc.clear();
      qc.setQueryData(["me"], s.user);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      qc.clear();
      window.location.href = "/login";
    },
  });
}
