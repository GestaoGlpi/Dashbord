import { fetchGlpiTicketsPage, type GlpiApiConfig } from "./glpi-api.functions";
import type { Dataset, Ticket } from "./types";

const API_KEY = "pontestur.glpiApi";

/** Dados da conexão API guardados no navegador do administrador. */
export function loadApiConfig(): GlpiApiConfig | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const v = JSON.parse(localStorage.getItem(API_KEY) ?? "null");
    return v?.url && v?.userToken ? v : null;
  } catch {
    return null;
  }
}

export function saveApiConfig(cfg: GlpiApiConfig | null) {
  if (cfg) localStorage.setItem(API_KEY, JSON.stringify(cfg));
  else localStorage.removeItem(API_KEY);
}

export type SyncMode =
  { kind: "months"; months: number } | { kind: "all" } | { kind: "incremental" };

export interface SyncProgress {
  loaded: number;
  total: number;
}

/** Mescla chamados pelo ID (os novos substituem os existentes). */
export function mergeTickets(current: Ticket[], incoming: Ticket[]): Ticket[] {
  const map = new Map(current.map((t) => [t.id, t]));
  for (const t of incoming) map.set(t.id, t);
  return Array.from(map.values()).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
}

export async function syncFromGlpi(
  cfg: GlpiApiConfig,
  mode: SyncMode,
  current: Dataset | null,
  onProgress?: (p: SyncProgress) => void,
): Promise<{ dataset: Dataset; fetched: number }> {
  const incremental =
    mode.kind === "incremental" && current?.source === "glpi-api" && current.syncedAt;
  const startedAt = new Date().toISOString();
  const fetched: Ticket[] = [];
  let offset: number | null = 0;
  while (offset != null) {
    const page: Awaited<ReturnType<typeof fetchGlpiTicketsPage>> = await fetchGlpiTicketsPage({
      data: {
        config: cfg,
        months: mode.kind === "months" ? mode.months : null,
        modifiedSince: incremental ? current!.syncedAt! : null,
        offset,
      },
    });
    fetched.push(...page.tickets);
    offset = page.nextOffset;
    onProgress?.({ loaded: fetched.length, total: page.total });
  }
  const tickets = incremental ? mergeTickets(current!.tickets, fetched) : mergeTickets([], fetched);
  const times = tickets.map((t) => new Date(t.openedAt).getTime());
  return {
    fetched: fetched.length,
    dataset: {
      source: "glpi-api",
      label: new URL(cfg.url).host,
      referenceDate: startedAt,
      coverageStart: incremental
        ? (current!.coverageStart ?? null)
        : times.length
          ? new Date(Math.min(...times)).toISOString()
          : null,
      syncedAt: startedAt,
      tickets,
    },
  };
}
