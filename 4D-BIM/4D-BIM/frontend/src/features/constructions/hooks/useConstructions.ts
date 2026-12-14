import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { constructionsApi, type ConstructionCreate, type ConstructionUpdate } from "@/api/constructions.api";

export function useConstructions() {
  return useQuery({ queryKey: ["constructions"], queryFn: constructionsApi.list });
}

export function useConstruction(code: string) {
  return useQuery({
    queryKey: ["construction", code],
    queryFn: () => constructionsApi.get(code),
    enabled: !!code,
    refetchInterval: (q) => (q.state.data?.status === "processing" ? 4000 : false),
  });
}

export function useCreateConstruction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ConstructionCreate) => constructionsApi.create(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["constructions"] }),
  });
}

export function useUpdateConstruction(code: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ConstructionUpdate) => constructionsApi.update(code, body),
    onSuccess: (c) => {
      qc.setQueryData(["construction", code], c);
      qc.invalidateQueries({ queryKey: ["timeline", code] });
      qc.invalidateQueries({ queryKey: ["constructions"] });
    },
  });
}
