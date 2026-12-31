import type { AutoMinutesValue } from "../glpi/auto-minutes";
import { withHistory, type ApiExtra, type ApiHistory } from "../glpi/api-history";
import {
  F,
  mapGlpiRow,
  personKey,
  rosterTeams,
  rowExtra,
  UNASSIGNED,
  type ApiClientField,
  type RosterEntry,
} from "../glpi/glpi-mapping";
import type { Dataset, Ticket } from "../glpi/types";
import { auditSync, readDoc, readSetting, writeDoc, writeSetting } from "./db.server";
import { BULK_FROM, loadHistory, type Reply } from "./glpi-history.server";

/** API REST do GLPI (apirest.php). As chaves ficam só no servidor e nunca voltam ao navegador. */
export interface GlpiApiSettings {
  url: string;
  appToken: string;
  userToken: string;
  /** Meses de histórico na carga completa (0 = tudo). */
  months: number;
  useGlpiSla: boolean;
  autoMinutes: AutoMinutesValue;
  /** O que o painel trata como cliente (padrão: a entidade). */
  clientField?: ApiClientField;
  /** Só estes técnicos aparecem, cada um na sua equipe. Vazio = todos, pelo grupo do chamado. */
  roster?: RosterEntry[];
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
export let apiProgress: { loaded: number; total: number; history?: boolean } | null = null;

type Credentials = Pick<GlpiApiSettings, "url" | "appToken" | "userToken">;

const HELP: Record<string, string> = {
  ERROR_APP_TOKEN_PARAMETERS_MISSING: "O GLPI exige o App-Token. Peça ao administrador do GLPI.",
  ERROR_WRONG_APP_TOKEN_PARAMETER: "App-Token incorreto ou não liberado para este endereço IP.",
  ERROR_GLPI_LOGIN_USER_TOKEN: "Token do usuário incorreto.",
  ERROR_LOGIN_PARAMETERS_MISSING: "Token do usuário não informado.",
  ERROR_NOT_ALLOWED_IP: "O GLPI não aceita conexões do IP deste servidor.",
  ERROR_RIGHT_MISSING: "O usuário da API não tem permissão para ler os chamados.",
};

async function request(url: string, headers: Record<string, string>): Promise<Reply> {
  let res: Response;
  let body: string;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...headers },
      // as chaves não podem seguir para outro endereço
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
    // a conexão também pode cair no meio da resposta
    body = await res.text();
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
  // "0-999/75920": o total só vem neste cabeçalho
  const total = Number(res.headers.get("content-range")?.split("/")[1]);
  return { json, total: total || (Array.isArray(json) ? json.length : 0) };
}
const call = async (url: string, headers: Record<string, string>): Promise<any> =>
  (await request(url, headers)).json;

async function withSession<T>(
  c: Credentials,
  fn: (get: (path: string) => Promise<any>, page: (path: string) => Promise<Reply>) => Promise<T>,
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
    return await fn(
      (path) => call(`${base}${path}`, headers),
      (path) => request(`${base}${path}`, headers),
    );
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

/** E-mail principal de cada usuário. */
async function loadUserEmails(get: (path: string) => Promise<any>): Promise<Map<number, string>> {
  const emails = new Map<number, string>();
  try {
    for (let start = 0; start < 100_000; start += 1000) {
      const rows = await get(`/UserEmail?range=${start}-${start + 999}&sort=id&order=ASC`);
      if (!Array.isArray(rows)) break;
      for (const r of rows) {
        const id = Number(r.users_id);
        if (r.email && (!emails.has(id) || Number(r.is_default))) emails.set(id, String(r.email));
      }
      if (rows.length < 1000) break;
    }
  } catch {
    /* sem permissão ou fim da lista: segue com o que houver */
  }
  return emails;
}

interface People {
  names: Map<number, string>;
  emails: Map<number, string>;
}

/**
 * Nomes da última leitura, para a atualização a cada minuto não reler todos os usuários.
 * Vale menos que a margem de 10 minutos da busca: um usuário novo se corrige sozinho.
 */
let peopleCache: { key: string; at: number; people: People } | null = null;
const NAMES_MS = 5 * 60_000;

async function readPeople(
  c: GlpiApiSettings,
  get: (path: string) => Promise<any>,
  reuse: boolean,
): Promise<People> {
  const byCompany = c.clientField === "company";
  const key = `${c.url}|${c.userToken}|${byCompany}`;
  if (reuse && peopleCache?.key === key && Date.now() - peopleCache.at < NAMES_MS)
    return peopleCache.people;
  const people: People = {
    names: await loadUserNames(get),
    emails: byCompany ? await loadUserEmails(get) : new Map(),
  };
  peopleCache = people.names.size ? { key, at: Date.now(), people } : null;
  return people;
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

/** Histórico guardado à parte do conjunto de chamados: não vai para o navegador. */
const HISTORY_DOC = "glpi_history";
interface HistoryStore {
  /** GLPI de onde veio: outro endereço recomeça do zero. */
  source: string;
  /** O que era tratado como cliente: ao mudar, a carga precisa ser completa. */
  clientField?: ApiClientField;
  /** Lista de técnicos usada na carga: ao mudar, também precisa ser completa. */
  roster?: string;
  /** Última falha ao ler o histórico completo, para não repetir a cada minuto. */
  failedAt: string | null;
  tickets: Record<string, { extra: ApiExtra; history: ApiHistory | null }>;
}
const HISTORY_RETRY_MS = 3_600_000;

/** Carga completa (substitui) ou só os chamados alterados desde a última (mescla pelo número). */
export async function syncFromApi(mode: "full" | "incremental", actor: Actor) {
  const cfg = readApiSettings();
  if (!cfg) throw new Error("API do GLPI não configurada.");
  const current = readDoc<Dataset>("dataset")?.data ?? null;
  const state = readApiState();
  const startedAt = new Date();
  const source = new URL(cfg.url).origin;
  const saved = readDoc<HistoryStore>(HISTORY_DOC)?.data ?? null;
  const known = saved?.source === source ? saved : null;
  const clientField = cfg.clientField ?? "client";
  const teams = rosterTeams(cfg.roster);
  const roster = JSON.stringify(teams ? [...teams] : []);
  // primeira vez, outro GLPI, outro campo de cliente ou outra lista de técnicos: carga completa
  const incremental =
    mode === "incremental" &&
    current?.source === "glpi-api" &&
    !!current.syncedAt &&
    !!known &&
    (known.clientField ?? "client") === clientField &&
    (known.roster ?? "[]") === roster;
  apiProgress = { loaded: 0, total: 0 };
  try {
    return await withSession(cfg, async (get, page) => {
      const { names, emails } = await readPeople(cfg, get, incremental);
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
      const store: HistoryStore = {
        source,
        clientField,
        roster,
        failedAt: known?.failedAt ?? null,
        tickets: {},
      };
      const map = new Map<number, Ticket>();
      if (incremental)
        for (const t of current!.tickets) {
          map.set(t.id, t);
          if (known!.tickets[t.id]) store.tickets[t.id] = known!.tickets[t.id];
        }
      let fetched = 0;
      let unassigned = 0;
      let outside = 0;
      for (let start = 0; ; start += PAGE) {
        qs.set("range", `${start}-${start + PAGE - 1}`);
        const r = await get(`/search/Ticket?${qs}`);
        const rows: Record<string, unknown>[] = Array.isArray(r?.data) ? r.data : [];
        for (const row of rows) {
          const t = mapGlpiRow(row, {
            names,
            emails,
            useGlpiSla: cfg.useGlpiSla,
            clientField,
            teams,
          });
          if (!t) continue;
          fetched++;
          // sem técnico: em geral vai para a lixeira. Entra no painel quando alguém for atribuído
          const nobody = t.technician === UNASSIGNED;
          if (nobody || (teams && !teams.has(personKey(t.technician)))) {
            if (nobody) unassigned++;
            else outside++;
            map.delete(t.id);
            delete store.tickets[t.id];
            continue;
          }
          map.set(t.id, t);
          store.tickets[t.id] = {
            extra: rowExtra(row),
            history: known?.tickets[t.id]?.history ?? null,
          };
        }
        const total = Number(r?.totalcount ?? 0);
        apiProgress = { loaded: Math.min(start + rows.length, total), total };
        if (!rows.length || start + PAGE >= total) break;
      }
      if (!incremental && !fetched)
        throw new Error(
          "Nenhum chamado visível para o usuário da API. Confira o perfil dele no GLPI.",
        );

      const save = () => {
        const now = Date.now();
        const tickets = Array.from(map.values(), (t) => {
          const h = store.tickets[t.id];
          return withHistory(t, h?.history ?? undefined, h?.extra, now, teams);
        }).sort((x, y) => x.openedAt.localeCompare(y.openedAt));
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
      };

      // histórico: só dos chamados que mudaram desde a última leitura
      const wanted = new Map<number, string | null>();
      for (const t of map.values()) {
        const h = store.tickets[t.id]?.history;
        if (!h || h.version !== (t.updatedAt ?? null)) wanted.set(t.id, t.updatedAt ?? null);
      }
      const bulk = wanted.size >= BULK_FROM;
      const wait =
        incremental &&
        bulk &&
        !!store.failedAt &&
        startedAt.getTime() - new Date(store.failedAt).getTime() < HISTORY_RETRY_MS;
      let problem = wait ? " Histórico não lido: nova tentativa em até 1 hora." : "";
      if (wanted.size && !wait) {
        // a leitura completa leva alguns minutos: os chamados já aparecem antes dela
        if (bulk) save();
        try {
          const loaded = await loadHistory(page, wanted, names, (loadedPages, total) => {
            apiProgress = { loaded: loadedPages, total, history: true };
          });
          for (const [id, history] of loaded) store.tickets[id].history = history;
          if (bulk) store.failedAt = null;
        } catch (e: any) {
          // sem o histórico, os chamados continuam valendo
          if (bulk) store.failedAt = startedAt.toISOString();
          problem = ` Histórico não lido: ${String(e?.message ?? e).slice(0, 150)}`;
        }
      }
      save();
      if (fetched || !incremental) writeDoc(HISTORY_DOC, store, actor.id);
      const left = [
        ...(unassigned ? [`${unassigned} sem técnico`] : []),
        ...(outside ? [`${outside} de técnicos que não estão na lista`] : []),
      ];

      writeSetting(API_STATE, {
        lastRunAt: startedAt.toISOString(),
        lastFullAt: incremental ? (state.lastFullAt ?? null) : startedAt.toISOString(),
        lastFullAttemptAt: incremental
          ? (state.lastFullAttemptAt ?? null)
          : startedAt.toISOString(),
        lastStatus: "ok",
        lastMessage: `${fetched} chamado(s) lidos${left.length ? ` (fora do painel: ${left.join(" e ")})` : ""}; ${map.size} no conjunto.${problem}`,
      } satisfies SyncState);
      auditSync(actor.id, actor.label, "glpi_api_sync", new URL(cfg.url).host, {
        mode: incremental ? "incremental" : "full",
        fetched,
      });
      return { fetched, total: map.size };
    });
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
