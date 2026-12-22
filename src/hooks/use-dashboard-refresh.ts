import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { loadApiConfig, syncFromGlpi } from "@/lib/glpi/sync";
import { runSqlSyncFn } from "@/lib/glpi/sync.functions";
import { readDocument, writeDocument, recordActivity } from "@/lib/workspace";
import type { Dataset } from "@/lib/glpi/types";
import { docQueryKey } from "./use-workspace";

export interface RefreshConfig {
  /** Intervalo padrão em minutos para quem ainda não escolheu no cabeçalho (0 = usa 5 min). */
  intervalMin: 0 | 15 | 30 | 60;
  /** URL base do GLPI para abrir chamados. */
  glpiBaseUrl: string;
}

export const DEFAULT_REFRESH: RefreshConfig = { intervalMin: 0, glpiBaseUrl: "" };

/** Intervalos oferecidos no cabeçalho, em segundos (0 = desligado). */
export const AUTO_REFRESH_OPTIONS = [0, 30, 60, 300, 900] as const;
export type AutoRefreshSeconds = (typeof AUTO_REFRESH_OPTIONS)[number];

export function autoRefreshLabel(sec: number): string {
  if (!sec) return "Desligado";
  return sec < 60 ? `${sec}s` : `${sec / 60} min`;
}

/** Padrão da aplicação (as fontes JSON já eram relidas a cada 5 minutos). */
const DEFAULT_SECONDS = 300;

const PREF_KEY = "painel:auto-refresh";

/**
 * Intervalo escolhido por quem usa o painel (guardado neste navegador). Sem escolha,
 * vale o padrão definido pelo administrador em Configurações → Atualização.
 */
export function useAutoRefreshPreference(adminDefaultMin: number) {
  const [pref, setPref] = useState<number | null>(() => {
    if (typeof localStorage === "undefined") return null;
    const v = localStorage.getItem(PREF_KEY);
    return v != null && AUTO_REFRESH_OPTIONS.includes(Number(v) as AutoRefreshSeconds)
      ? Number(v)
      : null;
  });
  const set = useCallback((sec: number) => {
    setPref(sec);
    localStorage.setItem(PREF_KEY, String(sec));
  }, []);
  return [pref ?? (adminDefaultMin * 60 || DEFAULT_SECONDS), set] as const;
}

export interface RefreshState {
  refresh: (silent?: boolean) => Promise<void>;
  refreshing: boolean;
  /** Última atualização concluída com sucesso. */
  lastUpdatedAt: number | null;
  /** Falha da última tentativa (os dados anteriores continuam na tela). */
  lastError: string | null;
  /** Próxima atualização automática (null = desligada ou pausada). */
  nextAt: number | null;
  /** Aba em segundo plano: o temporizador fica parado. */
  paused: boolean;
}

/**
 * Atualização manual e automática no navegador.
 * - Administrador com origem GLPI: busca chamados novos/alterados e salva a lista compartilhada.
 * - Todos: recarrega os dados compartilhados, cobranças e gráficos SQL/JSON.
 * Os filtros e a rolagem ficam como estão (só os dados são trocados). Com a aba em segundo
 * plano o temporizador para (Page Visibility API) e, ao voltar, atualiza se já passou da hora.
 * Falhas automáticas não interrompem: os últimos dados válidos ficam na tela e a próxima
 * tentativa acontece no ciclo seguinte.
 */
export function useDashboardRefresh(opts: {
  dataset: Dataset;
  isShared: boolean;
  isAdmin: boolean;
  /** Os dados iniciais já chegaram. */
  loaded: boolean;
  /** Intervalo automático em segundos (0 = desligado). */
  intervalSec: number;
}): RefreshState {
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [paused, setPaused] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );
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
        let message = "Dados atualizados.";
        if (isAdmin && isShared && dataset.source === "glpi-api" && cfg) {
          const { dataset: next, fetched } = await syncFromGlpi(
            cfg,
            { kind: "incremental" },
            dataset,
          );
          await writeDocument("dataset", next);
          await recordActivity("glpi_api_sync", next.label ?? null, { incremental: true, fetched });
          message = `Sincronizado: ${fetched} chamado(s) novo(s)/alterado(s).`;
        } else if (isAdmin && isShared && dataset.source === "glpi-sql") {
          const r = await runSqlSyncFn({ data: { mode: "incremental" } });
          message = `Sincronizado com o banco do GLPI: ${r.fetched} chamado(s) novo(s)/alterado(s).`;
        }
        // 1) chamados: busca explícita, que falha de verdade sem rede (e mantém os dados em cache)
        await qc.fetchQuery({
          queryKey: docQueryKey("dataset"),
          queryFn: async () => (await readDocument<Dataset>("dataset")) ?? null,
          staleTime: 0,
          retry: 0,
          networkMode: "always",
        });
        // 2) demais dados: recarregados sem apagar o que está na tela
        await Promise.all([
          qc.invalidateQueries({
            queryKey: ["workspace"],
            predicate: (q) => q.queryKey[1] !== "dataset",
          }),
          qc.invalidateQueries({ queryKey: ["charges"] }),
          qc.invalidateQueries({ queryKey: ["sql"] }),
          qc.invalidateQueries({ queryKey: ["json"] }),
        ]);
        setLastUpdatedAt(Date.now());
        setLastError(null);
        if (!silent) toast.success(message);
      } catch (e: any) {
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        const msg = offline ? "Sem conexão com a internet." : (e?.message ?? String(e));
        setLastError(msg);
        // automática: só o aviso discreto no cabeçalho; manual: avisa também
        if (!silent) toast.error(`Falha na atualização: ${msg}`);
      } finally {
        lock.current = false;
        setRefreshing(false);
      }
    },
    [qc],
  );

  // a carga inicial conta como primeira atualização
  useEffect(() => {
    if (opts.loaded) setLastUpdatedAt((t) => t ?? Date.now());
  }, [opts.loaded]);

  // pausa com a aba em segundo plano
  useEffect(() => {
    const onVis = () => setPaused(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // agenda a próxima atualização a partir da última tentativa
  const lastAttempt = useRef(Date.now());
  useEffect(() => {
    if (!refreshing) lastAttempt.current = Date.now();
  }, [refreshing]);

  useEffect(() => {
    const ms = opts.intervalSec * 1000;
    if (!ms || paused) {
      setNextAt(null);
      return;
    }
    const due = lastAttempt.current + ms;
    // voltando à aba depois do horário: atualiza já
    const wait = Math.max(0, due - Date.now());
    setNextAt(Date.now() + wait);
    const t = setTimeout(() => {
      lastAttempt.current = Date.now();
      void refresh(true);
    }, wait);
    return () => clearTimeout(t);
  }, [opts.intervalSec, paused, refresh, refreshing, lastUpdatedAt, lastError]);

  return { refresh, refreshing, lastUpdatedAt, lastError, nextAt, paused };
}
