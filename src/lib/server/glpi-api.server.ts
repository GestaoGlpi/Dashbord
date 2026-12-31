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
import { companyNames, type CompanyEntry } from "../glpi/companies";
import { auditSync, readDoc, readSetting, writeDoc, writeSetting } from "./db.server";
import { BULK_FROM, loadHistory, retrying, type Reply } from "./glpi-history.server";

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
  /** Nomes corrigidos das empresas, quando o cliente é a empresa. */
  companies?: CompanyEntry[];
}
export interface SyncState {
  lastRunAt: string | null;
  lastFullAt?: string | null;
  /** Última tentativa de carga completa, com ou sem sucesso. */
  lastFullAttemptAt?: string | null;
  /** Por que a última carga completa foi recusada; some quando uma dá certo. */
  fullError?: string | null;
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
    throw Object.assign(
      new Error(HELP[code] ?? `GLPI respondeu ${res.status}: ${String(detail).slice(0, 200)}`),
      { code },
    );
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

type GetPage = (path: string) => Promise<Reply>;

/**
 * Todas as páginas de uma lista de apoio. Uma falha interrompe a carga, para nunca gravar chamados
 * com nomes pela metade. Só a falta de permissão é aceita, e quando a lista não é indispensável.
 */
async function readList(
  page: GetPage,
  path: string,
  what: string,
  required: boolean,
): Promise<Record<string, any>[]> {
  const out: Record<string, any>[] = [];
  try {
    for (let start = 0; ; start += 1000) {
      const r = await page(`${path}&range=${start}-${start + 999}`);
      if (Array.isArray(r.json)) out.push(...r.json);
      if (start + 1000 >= r.total) return out;
    }
  } catch (e: any) {
    const denied = e?.code === "ERROR_RIGHT_MISSING";
    if (denied && !required) return [];
    const why = denied ? "o usuário da API não tem permissão" : String(e?.message ?? e);
    throw new Error(`Não foi possível ler ${what} no GLPI: ${why}`, { cause: e });
  }
}

/** Nomes dos usuários: a busca de chamados devolve o número do técnico e do requerente. */
async function loadUserNames(page: GetPage, required = false): Promise<Map<number, string>> {
  const names = new Map<number, string>();
  // usuários na lixeira ainda aparecem em chamados antigos
  for (const deleted of [0, 1]) {
    const path = `/User?is_deleted=${deleted}&get_hateoas=false`;
    for (const u of await readList(page, path, "os usuários", required)) {
      const full = [u.firstname, u.realname].filter(Boolean).join(" ").trim();
      names.set(Number(u.id), full || String(u.name ?? ""));
    }
  }
  if (required && !names.size) throw new Error("O GLPI não devolveu nenhum usuário.");
  return names;
}

/** E-mail principal de cada usuário. */
async function loadUserEmails(page: GetPage): Promise<Map<number, string>> {
  const emails = new Map<number, string>();
  for (const r of await readList(page, "/UserEmail?sort=id&order=ASC", "os e-mails", true)) {
    const id = Number(r.users_id);
    if (r.email && (!emails.has(id) || Number(r.is_default))) emails.set(id, String(r.email));
  }
  if (!emails.size) throw new Error("O GLPI não devolveu nenhum e-mail de usuário.");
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

async function readPeople(c: GlpiApiSettings, page: GetPage, reuse: boolean): Promise<People> {
  const byCompany = c.clientField === "company";
  const key = `${c.url}|${c.userToken}|${byCompany}`;
  if (reuse && peopleCache?.key === key && Date.now() - peopleCache.at < NAMES_MS)
    return peopleCache.people;
  const people: People = {
    // com a lista de técnicos, sem os nomes todos os chamados ficariam de fora
    names: await loadUserNames(page, !!c.roster?.length),
    emails: byCompany ? await loadUserEmails(page) : new Map(),
  };
  peopleCache = people.names.size ? { key, at: Date.now(), people } : null;
  return people;
}

export async function testApi(c: Credentials) {
  return withSession(c, async (get, page) => {
    const r = await get("/search/Ticket?range=0-0&forcedisplay[0]=2");
    const names = await loadUserNames(page);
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
  /** Nomes das empresas usados na carga: ao mudar, também precisa ser completa. */
  companies?: string;
  /** Versão da leitura dos campos: ao mudar, a carga precisa ser completa. */
  fields?: number;
  /** Última falha ao ler o histórico completo, para não repetir a cada minuto. */
  failedAt: string | null;
  tickets: Record<string, { extra: ApiExtra; history: ApiHistory | null }>;
}
/**
 * Chamados sem técnico da lista: fora do painel, contados só nas análises de clientes.
 * Também ficam no servidor.
 */
export const OUTSIDE_DOC = "glpi_outside";
export interface OutsideStore {
  source: string;
  tickets: Ticket[];
}
/** 2: categoria com o caminho completo. */
const FIELDS_VERSION = 2;
const HISTORY_RETRY_MS = 3_600_000;
/** A carga completa automática não troca os chamados por um conjunto menor que esta parte deles. */
const MIN_KEPT = 0.8;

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
  const companies = clientField === "company" ? JSON.stringify(cfg.companies ?? []) : "";
  const companyMap = companyNames(cfg.companies);
  const savedOutside = readDoc<OutsideStore>(OUTSIDE_DOC)?.data ?? null;
  // primeira vez ou outra configuração do que é cliente, técnico ou empresa: carga completa
  const incremental =
    mode === "incremental" &&
    current?.source === "glpi-api" &&
    !!current.syncedAt &&
    !!known &&
    savedOutside?.source === source &&
    known.fields === FIELDS_VERSION &&
    (known.companies ?? "") === companies &&
    (known.clientField ?? "client") === clientField &&
    (known.roster ?? "[]") === roster;
  apiProgress = { loaded: 0, total: 0 };
  try {
    return await withSession(cfg, async (_get, rawPage) => {
      const page = retrying(rawPage);
      const { names, emails } = await readPeople(cfg, page, incremental);
      const qs = new URLSearchParams({ sort: String(F.id), order: "ASC" });
      Object.values(F).forEach((f, i) => qs.set(`forcedisplay[${i}]`, String(f)));
      const since = (field: number, value: string) => {
        qs.set("criteria[0][field]", String(field));
        qs.set("criteria[0][searchtype]", "morethan");
        qs.set("criteria[0][value]", value);
      };
      let from = "";
      if (incremental)
        // margem de 10 minutos para não perder alterações concorrentes
        since(F.modifiedAt, brt(new Date(new Date(current!.syncedAt!).getTime() - 600_000)));
      else if (cfg.months) {
        const first = new Date(startedAt.getFullYear(), startedAt.getMonth() - cfg.months, 1);
        from = brt(first).slice(0, 10);
        since(F.openedAt, `${from} 00:00:00`);
      }
      const store: HistoryStore = {
        source,
        clientField,
        roster,
        companies,
        fields: FIELDS_VERSION,
        failedAt: known?.failedAt ?? null,
        tickets: {},
      };
      const map = new Map<number, Ticket>();
      const outsideMap = new Map<number, Ticket>(
        incremental ? savedOutside!.tickets.map((t) => [t.id, t]) : [],
      );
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
        const { json: r } = await page(`/search/Ticket?${qs}`);
        const rows: Record<string, unknown>[] = Array.isArray(r?.data) ? r.data : [];
        const total = Number(r?.totalcount ?? NaN);
        // página vazia ou pela metade: gravar assim apagaria chamados que existem
        if (!Number.isFinite(total) || rows.length < Math.min(PAGE, total - start))
          throw new Error(
            `O GLPI devolveu uma lista incompleta: ${start + rows.length} de ${Number.isFinite(total) ? total : "?"} chamados.`,
          );
        for (const row of rows) {
          const t = mapGlpiRow(row, {
            names,
            emails,
            useGlpiSla: cfg.useGlpiSla,
            clientField,
            companies: companyMap,
            teams,
          });
          if (!t) continue;
          fetched++;
          // sem técnico: em geral vai para a lixeira. Entra no painel quando alguém for atribuído
          const nobody = t.technician === UNASSIGNED;
          if (nobody || (teams && !teams.has(personKey(t.technician)))) {
            if (nobody) unassigned++;
            else outside++;
            outsideMap.set(t.id, t);
            map.delete(t.id);
            delete store.tickets[t.id];
            continue;
          }
          outsideMap.delete(t.id);
          map.set(t.id, t);
          store.tickets[t.id] = {
            extra: rowExtra(row),
            history: known?.tickets[t.id]?.history ?? null,
          };
        }
        apiProgress = { loaded: Math.min(start + rows.length, total), total };
        if (start + PAGE >= total) break;
      }
      if (!incremental && !fetched)
        throw new Error(
          "Nenhum chamado visível para o usuário da API. Confira o perfil dele no GLPI.",
        );
      if (!incremental && !map.size)
        throw new Error(
          `${fetched} chamados lidos, mas nenhum é de um técnico da lista. Confira "Técnicos e equipes".`,
        );
      // queda brusca com a mesma configuração: só entra se um administrador mandar carregar tudo
      const sameSetup =
        current?.source === "glpi-api" &&
        !!known &&
        (known.clientField ?? "client") === clientField &&
        (known.roster ?? "[]") === roster;
      if (!incremental && sameSetup && !(mode === "full" && actor.id)) {
        const before = current.tickets.filter((t) => t.openedAt >= from).length;
        if (map.size < before * MIN_KEPT)
          throw new Error(
            `A carga completa trouxe só ${map.size} chamados, contra ${before} de antes. Se a queda for esperada, use "Carregar chamados".`,
          );
      }
      const found = new Set(Array.from(names.values(), personKey));
      const missing = (cfg.roster ?? []).filter((r) => !found.has(personKey(r.name)));

      const save = () => {
        const now = Date.now();
        const tickets = Array.from(map.values(), (t) => {
          const h = store.tickets[t.id];
          return withHistory(t, h?.history ?? undefined, h?.extra, now, teams);
        }).sort((x, y) => x.openedAt.localeCompare(y.openedAt));
        // antes dos chamados: a cópia das consultas é refeita quando eles mudam
        writeDoc(
          OUTSIDE_DOC,
          { source, tickets: Array.from(outsideMap.values()) } satisfies OutsideStore,
          actor.id,
        );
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
        fullError: incremental ? (state.fullError ?? null) : null,
        lastStatus: "ok",
        lastMessage: `${fetched} chamado(s) lidos${left.length ? ` (fora do painel: ${left.join(" e ")})` : ""}; ${map.size} no conjunto.${missing.length ? ` Não achei no GLPI: ${missing.map((r) => r.name).join(", ")}.` : ""}${problem}`,
      } satisfies SyncState);
      auditSync(actor.id, actor.label, "glpi_api_sync", new URL(cfg.url).host, {
        mode: incremental ? "incremental" : "full",
        fetched,
      });
      return { fetched, total: map.size };
    });
  } catch (e: any) {
    const message = String(e?.message ?? e).slice(0, 300);
    writeSetting(API_STATE, {
      ...state,
      ...(incremental ? {} : { lastFullAttemptAt: startedAt.toISOString(), fullError: message }),
      lastRunAt: startedAt.toISOString(),
      lastStatus: "error",
      lastMessage: `${message}${current?.tickets.length ? " Os chamados anteriores foram mantidos." : ""}`,
    } satisfies SyncState);
    throw e;
  } finally {
    apiProgress = null;
  }
}
