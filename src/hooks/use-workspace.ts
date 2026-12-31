import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { deleteDocument, readDocument, writeDocument, type DocumentKey } from "@/lib/workspace";
import type { Dataset } from "@/lib/glpi/types";

export const docQueryKey = (key: DocumentKey) => ["workspace", key] as const;

/**
 * Lê um documento compartilhado do servidor; recarrega ao voltar à aba. A atualização
 * periódica fica com o controle de atualização automática do cabeçalho.
 */
export function useWorkspaceDoc<T>(key: DocumentKey, enabled = true) {
  return useQuery({
    queryKey: docQueryKey(key),
    queryFn: async () => (await readDocument<T>(key)) ?? null,
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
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

/** Conjunto de dados compartilhado; sem conjunto carregado, a lista de chamados fica vazia. */
export function useDataset() {
  const q = useWorkspaceDoc<Dataset>("dataset");
  const dataset = useMemo<Dataset>(() => {
    if (q.data?.data) return q.data.data;
    return {
      source: "none",
      label: "Nenhum chamado carregado",
      referenceDate: new Date().toISOString(),
      coverageStart: null,
      syncedAt: null,
      tickets: [],
    };
  }, [q.data]);
  return {
    dataset,
    isShared: !!q.data?.data,
    isLoading: q.isLoading,
    /** A primeira leitura falhou: não há o que mostrar, mas pode haver chamados no servidor. */
    loadError: q.data === undefined ? q.error : null,
    refetch: q.refetch,
  };
}
