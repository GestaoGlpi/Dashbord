import type { AutoMinutesValue } from "../glpi/auto-minutes";
import { F, mapGlpiRow } from "../glpi/glpi-mapping";
import type { Dataset, Ticket } from "../glpi/types";
import { auditSync, readDoc, readSetting, writeDoc, writeSetting } from "./db.server";

/** API REST do GLPI (apirest.php). As chaves ficam só no servidor e nunca voltam ao navegador. */
export interface GlpiApiSettings {
  url: string;
  appToken: string;
  userToken: string;
  /** Meses de histórico na carga completa (0 = tudo). */
  months: number;
  useGlpiSla: boolean;
  autoMinutes: AutoMinutesValue;
}
export interface SyncState {
  lastRunAt: string | null;
  lastFullAt?: string | null;
  /** Última tentativa de carga completa, com ou sem sucesso. */
  lastFullAttemptAt?: string | null;
  lastStatus: "ok" | "error" | null;
  lastMessage: string | null;
}
export type Actor = { id: string | null; label: string | null };

export const API_SETTING = "glpi_api";
export const API_STATE = "glpi_api_state";
const PAGE = 500;

export const readApiSettings = () => readSetting<GlpiApiSettings>(API_SETTING);
export const readApiState = (): SyncState =>
  readSetting<SyncState>(API_STATE) ?? { lastRunAt: null, lastStatus: null, lastMessage: null };

/** Andamento da carga em curso, para a tela acompanhar. */
export let apiProgress: { loaded: number; total: number } | null = null;

type Credentials = Pick<GlpiApiSettings, "url" | "appToken" | "userToken">;

const HELP: Record<string, string> = {
  ERROR_APP_TOKEN_PARAMETERS_MISSING: "O GLPI exige o App-Token. Peça ao administrador do GLPI.",
  ERROR_WRONG_APP_TOKEN_PARAMETER: "App-Token incorreto ou não liberado para este endereço IP.",
  ERROR_GLPI_LOGIN_USER_TOKEN: "Token do usuário incorreto.",
  ERROR_LOGIN_PARAMETERS_MISSING: "Token do usuário não informado.",
  ERROR_NOT_ALLOWED_IP: "O GLPI não aceita conexões do IP deste servidor.",
  ERROR_RIGHT_MISSING: "O usuário da API não tem permissão para ler os chamados.",
};

async function call(url: string, headers: Record<string, string>): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...headers },
      // as chaves não podem seguir para outro endereço
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e: any) {
    throw new Error(
      e?.name === "TimeoutError"
        ? "Tempo esgotado ao contatar o GLPI."
        : `Não foi possível acessar ${new URL(url).host}.`,
      { cause: e },
    );
  }
  if (res.status >= 300 && res.status < 400)
    throw new Error(
      `O endereço redireciona para ${res.headers.get("location")?.split("?")[0] ?? "outro"}. Use o endereço final da API.`,
    );
  const body = await res.text();
  let json: any = null;
  try {
    json = body ? JSON.parse(body) : null;
  } catch {
    if (res.ok)
      throw new Error("A resposta não é da API do GLPI. Confira se a URL termina em apirest.php.");
  }
  if (!res.ok) {
    const code = Array.isArray(json) ? String(json[0]) : "";
    const detail = Array.isArray(json) ? json.join(" — ") : res.statusText;
    throw new Error(HELP[code] ?? `GLPI respondeu ${res.status}: ${String(detail).slice(0, 200)}`);
  }
  return json;
}

async function withSession<T>(
  c: Credentials,
  fn: (get: (path: string) => Promise<any>) => Promise<T>,
): Promise<T> {
  const base = c.url.replace(/\/+$/, "");
  const app: Record<string, string> = c.appToken ? { "App-Token": c.appToken } : {};
  const init = await call(`${base}/initSession`, {
    ...app,
    Authorization: `user_token ${c.userToken}`,
  });
  if (!init?.session_token) throw new Error("O GLPI não retornou uma sessão.");
  const headers = { ...app, "Session-Token": String(init.session_token) };
  try {
    return await fn((path) => call(`${base}${path}`, headers));
  } finally {
    await call(`${base}/killSession`, headers).catch(() => undefined);
  }
}

/** Nomes dos usuários: a busca de chamados devolve o número do técnico e do requerente. */
async function loadUserNames(get: (path: string) => Promise<any>): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  // usuários na lixeira ainda aparecem em chamados antigos
  for (const deleted of [0, 1]) {
    try {
      for (let start = 0; start < 100_000; start += 1000) {
        const rows = await get(
          `/User?range=${start}-${start + 999}&is_deleted=${deleted}&get_hateoas=false`,
        );
        if (!Array.isArray(rows)) break;
        for (const u of rows) {
          const full = [u.firstname, u.realname].filter(Boolean).join(" ").trim();
          names.set(Number(u.id), full || String(u.name ?? ""));
        }
        if (rows.length < 1000) break;
      }
    } catch {
      /* sem permissão para ler usuários ou fim da lista: segue com o que houver */
    }
  }
  return names;
}

/**
 * Nomes da última leitura, para a atualização a cada minuto não reler todos os usuários.
 * Vale menos que a margem de 10 minutos da busca: um usuário novo se corrige sozinho.
 */
let namesCache: { key: string; at: number; names: Map<number, string> } | null = null;
const NAMES_MS = 5 * 60_000;

async function userNames(c: Credentials, get: (path: string) => Promise<any>, reuse: boolean) {
  const key = `${c.url}|${c.userToken}`;
  if (reuse && namesCache?.key === key && Date.now() - namesCache.at < NAMES_MS)
    return namesCache.names;
  const names = await loadUserNames(get);
  namesCache = names.size ? { key, at: Date.now(), names } : null;
  return names;
}

export async function testApi(c: Credentials) {
  return withSession(c, async (get) => {
    const r = await get("/search/Ticket?range=0-0&forcedisplay[0]=2");
    const names = await loadUserNames(get);
    return { tickets: Number(r?.totalcount ?? 0), users: names.size };
  });
}

const brt = (d: Date) =>
  new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 19).replace("T", " ");

/** Carga completa (substitui) ou só os chamados alterados desde a última (mescla pelo número). */
export async function syncFromApi(mode: "full" | "incremental", actor: Actor) {
  const cfg = readApiSettings();
  if (!cfg) throw new Error("API do GLPI não configurada.");
  const current = readDoc<Dataset>("dataset")?.data ?? null;
  const state = readApiState();
  const startedAt = new Date();
  const incremental =
    mode === "incremental" && current?.source === "glpi-api" && !!current.syncedAt;
  apiProgress = { loaded: 0, total: 0 };
  try {
    const fetched = await withSession(cfg, async (get) => {
      const names = await userNames(cfg, get, incremental);
      const qs = new URLSearchParams({ sort: String(F.id), order: "ASC" });
      Object.values(F).forEach((f, i) => qs.set(`forcedisplay[${i}]`, String(f)));
      const since = (field: number, value: string) => {
        qs.set("criteria[0][field]", String(field));
        qs.set("criteria[0][searchtype]", "morethan");
        qs.set("criteria[0][value]", value);
      };
      if (incremental)
        // margem de 10 minutos para não perder alterações concorrentes
        since(F.modifiedAt, brt(new Date(new Date(current!.syncedAt!).getTime() - 600_000)));
      else if (cfg.months) {
        const from = new Date(startedAt.getFullYear(), startedAt.getMonth() - cfg.months, 1);
        since(F.openedAt, `${brt(from).slice(0, 10)} 00:00:00`);
      }
      const out: Ticket[] = [];
      for (let start = 0; ; start += PAGE) {
        qs.set("range", `${start}-${start + PAGE - 1}`);
        const r = await get(`/search/Ticket?${qs}`);
        const rows: Record<string, unknown>[] = Array.isArray(r?.data) ? r.data : [];
        for (const row of rows) {
          const t = mapGlpiRow(row, { names, useGlpiSla: cfg.useGlpiSla });
          if (t) out.push(t);
        }
        const total = Number(r?.totalcount ?? 0);
        apiProgress = { loaded: Math.min(start + rows.length, total), total };
        if (!rows.length || start + PAGE >= total) return out;
      }
    });
    if (!incremental && !fetched.length)
      throw new Error(
        "Nenhum chamado visível para o usuário da API. Confira o perfil dele no GLPI.",
      );
    const map = new Map<number, Ticket>(incremental ? current!.tickets.map((t) => [t.id, t]) : []);
    for (const t of fetched) map.set(t.id, t);
    const tickets = Array.from(map.values()).sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    writeDoc(
      "dataset",
      {
        source: "glpi-api",
        label: new URL(cfg.url).host,
        referenceDate: startedAt.toISOString(),
        coverageStart: tickets[0]?.openedAt ?? null,
        syncedAt: startedAt.toISOString(),
        tickets,
      } satisfies Dataset,
      actor.id,
    );
    writeSetting(API_STATE, {
      lastRunAt: startedAt.toISOString(),
      lastFullAt: incremental ? (state.lastFullAt ?? null) : startedAt.toISOString(),
      lastFullAttemptAt: incremental ? (state.lastFullAttemptAt ?? null) : startedAt.toISOString(),
      lastStatus: "ok",
      lastMessage: `${fetched.length} chamado(s) lidos; ${tickets.length} no conjunto.`,
    } satisfies SyncState);
    auditSync(actor.id, actor.label, "glpi_api_sync", new URL(cfg.url).host, {
      mode: incremental ? "incremental" : "full",
      fetched: fetched.length,
    });
    return { fetched: fetched.length, total: tickets.length };
  } catch (e: any) {
    writeSetting(API_STATE, {
      ...state,
      ...(incremental ? {} : { lastFullAttemptAt: startedAt.toISOString() }),
      lastRunAt: startedAt.toISOString(),
      lastStatus: "error",
      lastMessage: String(e?.message ?? e).slice(0, 300),
    } satisfies SyncState);
    throw e;
  } finally {
    apiProgress = null;
  }
}
