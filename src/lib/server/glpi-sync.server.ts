import { GLPI_TICKETS_SQL, mapSqlRow, type GlpiSqlRow } from "../glpi/glpi-mapping";
import type { Dataset, Ticket } from "../glpi/types";
import { audit, readDoc, readSetting, writeDoc, writeSetting } from "./db.server";
import { connectGlpi, loadGlpiDbConfig, runReadOnly } from "./glpi-sql.server";

/** Configuração da sincronização das métricas a partir do banco do GLPI. */
export interface SqlSyncConfig {
  /** Meses de histórico na carga completa (0 = todo o histórico). */
  months: number;
  /** Usar o prazo do SLA do GLPI (time_to_resolve) em vez das 24 h fixas. */
  useGlpiSla: boolean;
  /** Fuso do banco do GLPI. */
  tzOffset: string;
  /** Sincronização automática no servidor, em minutos (0 = desligada). */
  autoMinutes: 0 | 15 | 30 | 60;
}

export interface SqlSyncState {
  lastRunAt: string | null;
  lastStatus: "ok" | "error" | null;
  lastMessage: string | null;
}

export const SYNC_CONFIG_KEY = "glpi_sql_sync";
export const SYNC_STATE_KEY = "glpi_sql_sync_state";
export const DEFAULT_SYNC_CONFIG: SqlSyncConfig = {
  months: 24,
  useGlpiSla: true,
  tzOffset: "-03:00",
  autoMinutes: 0,
};

export const readSyncConfig = (): SqlSyncConfig => ({
  ...DEFAULT_SYNC_CONFIG,
  ...(readSetting<SqlSyncConfig>(SYNC_CONFIG_KEY) ?? {}),
});
export const readSyncState = (): SqlSyncState =>
  readSetting<SqlSyncState>(SYNC_STATE_KEY) ?? {
    lastRunAt: null,
    lastStatus: null,
    lastMessage: null,
  };

const PAGE = 5000;

function fmtDb(d: Date, offset: string) {
  // converte para o fuso do banco e formata "AAAA-MM-DD HH:MM:SS"
  const sign = offset.startsWith("-") ? -1 : 1;
  const [hh, mm] = offset.slice(1).split(":").map(Number);
  const local = new Date(d.getTime() + sign * (hh * 60 + (mm || 0)) * 60_000);
  return local.toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Sincroniza a lista de chamados das métricas automáticas a partir do banco do GLPI.
 * - "full": carrega os últimos N meses (ou tudo) e substitui o conjunto;
 * - "incremental": busca apenas chamados alterados desde a última sincronização e mescla pelo ID.
 */
export async function syncFromGlpiDb(
  mode: "full" | "incremental",
  actor: { id: string | null; label: string | null },
): Promise<{ fetched: number; total: number }> {
  const cfg = readSyncConfig();
  const current = readDoc<Dataset>("dataset")?.data ?? null;
  const incremental =
    mode === "incremental" && current?.source === "glpi-sql" && !!current.syncedAt;
  const startedAt = new Date();
  try {
    const since =
      !incremental && cfg.months > 0
        ? new Date(startedAt.getFullYear(), startedAt.getMonth() - cfg.months, 1)
        : new Date("1970-01-01T00:00:00Z");
    // margem de 10 minutos para não perder alterações concorrentes
    const modSince = incremental
      ? new Date(new Date(current!.syncedAt!).getTime() - 10 * 60_000)
      : new Date("1970-01-01T00:00:00Z");
    const conn = await connectGlpi(loadGlpiDbConfig());
    const fetched: Ticket[] = [];
    try {
      let lastId = 0;
      for (;;) {
        const res = await runReadOnly(
          GLPI_TICKETS_SQL,
          [fmtDb(since, cfg.tzOffset), fmtDb(modSince, cfg.tzOffset), lastId, PAGE],
          {
            conn,
            maxRows: PAGE,
            skipGuard: true,
          },
        );
        for (const r of res.rows) {
          const t = mapSqlRow(r as unknown as GlpiSqlRow, cfg.tzOffset, cfg.useGlpiSla);
          if (t) fetched.push(t);
        }
        if (res.rows.length < PAGE) break;
        lastId = Number(res.rows[res.rows.length - 1].id);
      }
    } finally {
      await conn.end().catch(() => undefined);
    }
    const map = new Map<number, Ticket>(incremental ? current!.tickets.map((t) => [t.id, t]) : []);
    for (const t of fetched) map.set(t.id, t);
    const tickets = Array.from(map.values()).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    const dbCfg = loadGlpiDbConfig();
    const dataset: Dataset = {
      source: "glpi-sql",
      label: `${dbCfg.host}/${dbCfg.database}`,
      referenceDate: startedAt.toISOString(),
      coverageStart: incremental
        ? (current!.coverageStart ?? null)
        : (tickets[0]?.openedAt ?? null),
      syncedAt: startedAt.toISOString(),
      tickets,
    };
    writeDoc("dataset", dataset, actor.id);
    writeSetting(SYNC_STATE_KEY, {
      lastRunAt: startedAt.toISOString(),
      lastStatus: "ok",
      lastMessage: `${fetched.length} chamado(s) lidos; ${tickets.length} no conjunto.`,
    } satisfies SqlSyncState);
    audit(actor.id, actor.label, "glpi_sql_sync", dataset.label ?? null, {
      mode: incremental ? "incremental" : "full",
      fetched: fetched.length,
    });
    return { fetched: fetched.length, total: tickets.length };
  } catch (e: any) {
    writeSetting(SYNC_STATE_KEY, {
      lastRunAt: startedAt.toISOString(),
      lastStatus: "error",
      lastMessage: String(e?.message ?? e).slice(0, 300),
    } satisfies SqlSyncState);
    throw e;
  }
}

/** Sincronização automática (chamada pelo serviço de agendamento). */
export async function autoSyncIfDue(now = new Date()): Promise<string> {
  const cfg = readSyncConfig();
  if (!cfg.autoMinutes) return "sincronização automática desligada";
  if (!readSetting("glpi_db")) return "conexão SQL não configurada";
  const state = readSyncState();
  const dataset = readDoc<Dataset>("dataset")?.data;
  if (
    state.lastRunAt &&
    now.getTime() - new Date(state.lastRunAt).getTime() < (cfg.autoMinutes - 1) * 60_000
  )
    return "ainda no intervalo";
  const mode = dataset?.source === "glpi-sql" ? "incremental" : "full";
  const r = await syncFromGlpiDb(mode, { id: null, label: "Sincronização automática" });
  return `${mode}: ${r.fetched} lidos, ${r.total} no conjunto`;
}
