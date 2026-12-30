import type { AutoMinutesValue } from "../glpi/auto-minutes";
import { ticketsFromTable, type ClientField } from "../glpi/json-tickets";
import type { JsonSourceEntry } from "../glpi/json-source";
import type { Dataset } from "../glpi/types";
import {
  auditSync,
  readDatasetSource,
  readDoc,
  readSetting,
  writeDoc,
  writeSetting,
} from "./db.server";
import {
  readApiSettings,
  readApiState,
  syncFromApi,
  type Actor,
  type SyncState,
} from "./glpi-api.server";
import { readSyncConfig, readSyncState, syncFromGlpiDb } from "./glpi-sync.server";
import { fetchJsonTable } from "./json-fetch.server";

/** Lista de chamados a partir de uma fonte da biblioteca (ex.: PowerDash). */
export interface JsonDatasetConfig {
  sourceId: string | null;
  autoMinutes: AutoMinutesValue;
  /** Campo do GLPI tratado como cliente. */
  clientField?: ClientField;
}
export const JSON_DATASET_SETTING = "json_dataset";
const JSON_DATASET_STATE = "json_dataset_state";

export const readJsonDatasetConfig = (): JsonDatasetConfig =>
  readSetting<JsonDatasetConfig>(JSON_DATASET_SETTING) ?? { sourceId: null, autoMinutes: 15 };
export const readJsonDatasetState = (): SyncState =>
  readSetting<SyncState>(JSON_DATASET_STATE) ?? {
    lastRunAt: null,
    lastStatus: null,
    lastMessage: null,
  };

const TICKETS_MAX_BYTES = 40 * 1024 * 1024;

async function syncFromJson(actor: Actor) {
  const startedAt = new Date().toISOString();
  try {
    const { sourceId, clientField } = readJsonDatasetConfig();
    const source = readDoc<{ items: JsonSourceEntry[] }>("json_sources")?.data?.items?.find(
      (s) => s.id === sourceId,
    );
    if (!source) throw new Error("Escolha a fonte JSON que traz os chamados.");
    const table = await fetchJsonTable(source.url, 200_000, {
      maxBytes: TICKETS_MAX_BYTES,
      timeoutMs: 120_000,
    });
    const { tickets, skipped, extras } = ticketsFromTable(table, { clientField });
    // uma resposta vazia não apaga os chamados que já estão no painel
    if (!tickets.length) throw new Error("A fonte não trouxe nenhum chamado.");
    writeDoc(
      "dataset",
      {
        source: "json",
        label: source.name,
        referenceDate: startedAt,
        coverageStart: tickets[0].openedAt,
        syncedAt: startedAt,
        tickets,
      } satisfies Dataset,
      actor.id,
    );
    writeSetting(JSON_DATASET_STATE, {
      lastRunAt: startedAt,
      lastStatus: "ok",
      lastMessage: `${tickets.length} chamado(s)${skipped ? `; ${skipped} linha(s) sem número ou data ignoradas` : ""}.`,
    } satisfies SyncState);
    auditSync(actor.id, actor.label, "json_tickets_sync", source.name, { fetched: tickets.length });
    return { fetched: tickets.length, total: tickets.length, skipped, extras };
  } catch (e: any) {
    writeSetting(JSON_DATASET_STATE, {
      lastRunAt: startedAt,
      lastStatus: "error",
      lastMessage: String(e?.message ?? e).slice(0, 300),
    } satisfies SyncState);
    throw e;
  }
}

export type SyncSource = "glpi-api" | "glpi-sql" | "json";
export type SyncResult = { fetched: number; total: number };

/** Uma sincronização por vez: pedidos simultâneos aguardam a que já está em curso. */
let inFlight: { key: string; promise: Promise<SyncResult> } | null = null;

export async function syncDataset(
  source: SyncSource,
  mode: "full" | "incremental",
  actor: Actor,
): Promise<SyncResult> {
  const key = `${source}:${mode}`;
  while (inFlight) {
    if (inFlight.key === key) return inFlight.promise;
    await inFlight.promise.catch(() => undefined);
  }
  const promise = (
    source === "glpi-api"
      ? syncFromApi(mode, actor)
      : source === "glpi-sql"
        ? syncFromGlpiDb(mode, actor)
        : syncFromJson(actor)
  ).finally(() => {
    inFlight = null;
  });
  inFlight = { key, promise };
  return promise;
}

/** Atualiza a partir da origem atual. Sem `force`, aproveita uma carga de menos de 1 minuto. */
export async function refreshDataset(actor: Actor, force: boolean): Promise<SyncResult | null> {
  const ds = readDoc<Dataset>("dataset")?.data;
  if (!ds || (ds.source !== "glpi-api" && ds.source !== "glpi-sql" && ds.source !== "json"))
    return null;
  if (!force && ds.syncedAt && Date.now() - new Date(ds.syncedAt).getTime() < 60_000) return null;
  return syncDataset(ds.source, "incremental", actor);
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Atualização automática no servidor (serviço de agendamento), mesmo com o painel fechado. */
export async function autoSyncIfDue(now = new Date()): Promise<string> {
  const current = readDatasetSource() ?? "none";
  const api = readApiSettings();
  const json = readJsonDatasetConfig();
  const options: { source: SyncSource; minutes: number; ready: boolean; state: SyncState }[] = [
    {
      source: "glpi-api",
      minutes: api?.autoMinutes ?? 0,
      ready: !!api,
      state: readApiState(),
    },
    {
      source: "glpi-sql",
      minutes: readSyncConfig().autoMinutes,
      ready: !!readSetting("glpi_db"),
      state: readSyncState(),
    },
    {
      source: "json",
      minutes: json.autoMinutes,
      ready: !!json.sourceId,
      state: readJsonDatasetState(),
    },
  ];
  const enabled = options.filter((o) => o.minutes && o.ready);
  // mantém a origem em uso; só escolhe outra quando não há nenhuma sincronizável
  const syncable = options.some((o) => o.source === current);
  const o = syncable ? enabled.find((x) => x.source === current) : enabled[0];
  if (!o) return "atualização automática desligada";
  const { lastRunAt, lastFullAt, lastFullAttemptAt } = o.state;
  // folga de 30 s: o agendador não chama no segundo exato
  if (lastRunAt && now.getTime() - new Date(lastRunAt).getTime() < o.minutes * 60_000 - 30_000)
    return "ainda no intervalo";
  // API: carga completa uma vez por dia, para retirar chamados excluídos no GLPI
  const daily =
    o.source === "glpi-api" &&
    (!lastFullAt || now.getTime() - new Date(lastFullAt).getTime() > DAY);
  // a completa falhou há menos de 1 hora: segue com a incremental e tenta de novo depois
  const waitFull =
    !!lastFullAttemptAt && now.getTime() - new Date(lastFullAttemptAt).getTime() < HOUR;
  const mode = o.source === current && (!daily || waitFull) ? "incremental" : "full";
  const r = await syncDataset(o.source, mode, { id: null, label: "Sincronização automática" });
  return `${o.source} ${mode}: ${r.fetched} lidos, ${r.total} no conjunto`;
}
