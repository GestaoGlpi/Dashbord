import { useEffect, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { onKvChange } from "@/lib/backend/kv";
import { deleteDocument, readDocument, writeDocument, type DocumentKey } from "@/lib/workspace";
import { generateSampleDataset } from "@/lib/glpi/sample";
import type { Dataset } from "@/lib/glpi/types";

export const docQueryKey = (key: DocumentKey) => ["workspace", key] as const;

/** Lê um documento compartilhado; reflete alterações feitas em outras abas. */
export function useWorkspaceDoc<T>(key: DocumentKey, enabled = true) {
  const qc = useQueryClient();
  useEffect(() => {
    return onKvChange((k) => {
      if (k === `doc:${key}`) void qc.invalidateQueries({ queryKey: docQueryKey(key) });
    });
  }, [key, qc]);
  return useQuery({
    queryKey: docQueryKey(key),
    queryFn: async () => (await readDocument<T>(key)) ?? null,
    enabled,
    staleTime: 30_000,
  });
}

export function useSaveDoc<T>(key: DocumentKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: T) => writeDocument<T>(key, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: docQueryKey(key) }),
  });
}

export function useDeleteDoc(key: DocumentKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => deleteDocument(key),
    onSuccess: () => qc.invalidateQueries({ queryKey: docQueryKey(key) }),
  });
}

let sampleCache: Dataset | null = null;

/** Conjunto de dados compartilhado; sem conjunto carregado, usa dados de exemplo (fictícios). */
export function useDataset() {
  const q = useWorkspaceDoc<Dataset>("dataset");
  const dataset = useMemo<Dataset>(() => {
    if (q.data?.data) return q.data.data;
    sampleCache ??= generateSampleDataset();
    return sampleCache;
  }, [q.data]);
  return { dataset, isShared: !!q.data?.data, isLoading: q.isLoading, refetch: q.refetch };
}
