import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { loadApiConfig, syncFromGlpi } from "@/lib/glpi/sync";
import { runSqlSyncFn } from "@/lib/glpi/sync.functions";
import { writeDocument, recordActivity } from "@/lib/workspace";
import type { Dataset } from "@/lib/glpi/types";

export interface RefreshConfig {
  /** Intervalo em minutos (0 = desativado). */
  intervalMin: 0 | 15 | 30 | 60;
  /** URL base do GLPI para abrir chamados. */
  glpiBaseUrl: string;
}

export const DEFAULT_REFRESH: RefreshConfig = { intervalMin: 0, glpiBaseUrl: "" };

/**
 * Sincronização manual e temporizador no navegador.
 * - Administrador com origem GLPI e conexão válida: busca novos/alterados e salva a lista compartilhada.
 * - Demais casos: recarrega os dados compartilhados e invalida os gráficos SQL.
 * Depende da aplicação aberta; não equivale a sincronização permanente no servidor.
 */
export function useDashboardRefresh(opts: {
  dataset: Dataset;
  isShared: boolean;
  isAdmin: boolean;
  intervalMin: number;
}) {
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const lock = useRef(false);
  const latest = useRef(opts);
  latest.current = opts;

  const refresh = useCallback(
    async (silent = false) => {
      if (lock.current) return;
      lock.current = true;
      setRefreshing(true);
      try {
        const { dataset, isShared, isAdmin } = latest.current;
        const cfg = loadApiConfig();
        if (isAdmin && isShared && dataset.source === "glpi-api" && cfg) {
          const { dataset: next, fetched } = await syncFromGlpi(
            cfg,
            { kind: "incremental" },
            dataset,
          );
          await writeDocument("dataset", next);
          await recordActivity("glpi_api_sync", next.label ?? null, { incremental: true, fetched });
          if (!silent) toast.success(`Sincronizado: ${fetched} chamado(s) novo(s)/alterado(s).`);
        } else if (isAdmin && isShared && dataset.source === "glpi-sql") {
          const r = await runSqlSyncFn({ data: { mode: "incremental" } });
          if (!silent)
            toast.success(
              `Sincronizado com o banco do GLPI: ${r.fetched} chamado(s) novo(s)/alterado(s).`,
            );
        } else if (!silent) {
          toast.success("Dados atualizados.");
        }
        await qc.invalidateQueries({ queryKey: ["workspace"] });
        await qc.invalidateQueries({ queryKey: ["sql"] });
        await qc.invalidateQueries({ queryKey: ["json"] });
      } catch (e: any) {
        toast.error(`Falha na atualização: ${e?.message ?? e}`);
      } finally {
        lock.current = false;
        setRefreshing(false);
      }
    },
    [qc],
  );

  useEffect(() => {
    if (!opts.intervalMin) return;
    const t = setInterval(() => void refresh(true), opts.intervalMin * 60_000);
    return () => clearInterval(t);
  }, [opts.intervalMin, refresh]);

  return { refresh, refreshing };
}
