import type { Dataset } from "./types";

/** Dados do GLPI mais velhos que isto ganham um aviso. */
export const STALE_MS = 15 * 60_000;

/** Falha da última atualização (os dados anteriores continuam na tela). */
export interface RefreshError {
  message: string;
  /** Sem rede ou sem resposta do painel; false = o GLPI ou o servidor recusou. */
  offline: boolean;
}

export function toRefreshError(e: unknown): RefreshError {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return { message: "Sem conexão com a internet.", offline: true };
  const message = String((e as Error | null)?.message ?? e);
  // textos dos navegadores quando o servidor não responde
  if (/failed to fetch|networkerror|load failed/i.test(message))
    return { message: "O painel não respondeu.", offline: true };
  return { message, offline: false };
}

/** "14:05" no mesmo dia; "30/12 14:05" em outro. */
function fmtMoment(ms: number, now: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${time}`;
}

export interface DataStatus {
  tone: "ok" | "warn" | "off";
  text: string;
  /** Hora dos dados, para espaços pequenos. */
  at: string | null;
}

/** De quando são os chamados na tela: a hora da carga do GLPI, não a da leitura pelo navegador. */
export function dataStatus(
  dataset: Pick<Dataset, "source" | "syncedAt">,
  error: RefreshError | null,
  now = Date.now(),
): DataStatus {
  const failure = error?.offline ? "Sem conexão" : "Falha ao atualizar";
  if (dataset.source === "none")
    return error
      ? { tone: "warn", text: `${failure}: chamados não lidos`, at: null }
      : { tone: "off", text: "Sem chamados", at: null };
  const synced = dataset.syncedAt ? new Date(dataset.syncedAt).getTime() : null;
  const at = synced == null ? null : fmtMoment(synced, now);
  const of = at ? ` de ${at}` : "";
  if (error) return { tone: "warn", text: `${failure} · dados${of || " anteriores"}`, at };
  // CSV é importado à mão: não há carga para atrasar
  if (dataset.source === "csv") return { tone: "off", text: `CSV${of}`, at };
  const origin = dataset.source === "json" ? "Dados" : "Dados do GLPI";
  const stale = synced != null && now - synced > STALE_MS;
  return { tone: stale ? "warn" : "ok", text: `${origin}${of}${stale ? " · atrasados" : ""}`, at };
}
