import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  comparesPeriods,
  timeNote,
  checkLocalSql,
  explainLocalError,
  LOCAL_MAX_ROWS,
  LOCAL_TIMEOUT_MS,
} from "../glpi/local-sql";
import { extraColumns, LOCAL_COLUMNS, localTime, type LocalCell } from "../glpi/local-table";
import {
  partialNote,
  periodInProgress,
  previousPeriodFilters,
  previousRange,
} from "../glpi/metrics";
import {
  bindParams,
  paramsFromFilters,
  type DashboardParams,
  type ParamName,
} from "../glpi/sql-params";
import type { TimeMode } from "../glpi/ticket-history";
import { EMPTY_FILTERS, type Dataset, type Ticket } from "../glpi/types";
import { serverConfig } from "./config.server";
import { companyName, companyNames } from "../glpi/companies";
import { personKey } from "../glpi/glpi-mapping";
import { getDb, readDoc, readSetting } from "./db.server";
import { OUTSIDE_DOC, readApiSettings, type OutsideStore } from "./glpi-api.server";

/**
 * Cópia local dos chamados para a Central de consultas (DATA_DIR/consulta.db).
 *
 * É um arquivo separado de app.db: contas, sessões, chaves e configurações não existem nele.
 * As consultas rodam em outro processo, com o arquivo aberto só para leitura, limite de memória
 * e de tempo — uma consulta pesada é encerrada à força sem travar o painel.
 */
const file = () => path.join(serverConfig.dataDir, "consulta.db");
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

export interface LocalInfo {
  tickets: number;
  extras: string[];
  /** Última atualização dos chamados. */
  syncedAt: string | null;
  /** Abertura mais antiga (horário de Brasília). */
  first: string | null;
  /** O que a origem informa além dos dados principais. */
  has: { history: boolean; replies: boolean; reopenings: boolean };
}

/** Regras de cálculo escolhidas em Configurações → Dados. */
export const TIME_MODE_SETTING = "time_mode";
export const readTimeMode = (): TimeMode => readSetting<TimeMode>(TIME_MODE_SETTING) ?? "powerdash";

/**
 * Análises de clientes: somam os chamados sem técnico da lista e deixam de fora a própria empresa.
 * Dos que não têm técnico, só valem os de clientes já atendidos: os demais remetentes são avisos
 * automáticos e propaganda.
 */
function clientScope(dataset: Dataset | null): { extra: Ticket[]; hidden: string[] } {
  const cfg = dataset?.source === "glpi-api" ? readApiSettings() : null;
  const hidden = new Set(["Sem cliente"]);
  if (!cfg) return { extra: [], hidden: [...hidden] };
  const own = new Set<string>();
  if (cfg.clientField === "company") {
    const names = companyNames(cfg.companies);
    for (const d of serverConfig.allowedDomains) own.add(personKey(companyName(d, names)));
  }
  const attended = new Set<string>();
  for (const t of dataset!.tickets)
    if (own.has(personKey(t.client))) hidden.add(t.client);
    else attended.add(t.client);
  const saved = readDoc<OutsideStore>(OUTSIDE_DOC)?.data;
  return {
    extra: (saved?.tickets ?? []).filter((t) => attended.has(t.client) && !hidden.has(t.client)),
    hidden: [...hidden],
  };
}

let built: { stamp: string; info: LocalInfo } | null = null;

/** Muda quando os chamados ou as cobranças mudam. */
function currentStamp(): string {
  const db = getDb();
  const doc = db.prepare("SELECT updated_at AS u FROM documents WHERE key = 'dataset'").get() as
    { u: string } | undefined;
  const c = db.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM ticket_charges").get() as {
    m: number;
  };
  return `${doc?.u ?? "-"}|${c.m}|${readTimeMode()}`;
}

/** Garante a cópia em dia, refazendo-a só quando algo mudou. */
export function ensureLocalDb(): LocalInfo {
  const stamp = currentStamp();
  if (built?.stamp === stamp && existsSync(file())) return built.info;
  mkdirSync(serverConfig.dataDir, { recursive: true, mode: 0o700 });
  const dataset = readDoc<Dataset>("dataset")?.data ?? null;
  const tickets = dataset?.tickets ?? [];
  const extras = extraColumns(tickets);
  const tmp = `${file()}.${randomUUID()}.tmp`;
  const db = new DatabaseSync(tmp);
  try {
    db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;");
    const cols = [
      ...LOCAL_COLUMNS.map((c) => `${q(c.name)} ${c.type}`),
      // sem tipo: guarda número como número e texto como texto
      ...extras.map(q),
    ];
    db.exec(`CREATE TABLE chamados (${cols.join(", ")});
      CREATE TABLE chamados_sem_atendente (${cols.join(", ")});
      CREATE TABLE clientes_ocultos (cliente TEXT);
      CREATE TABLE cobrancas (chamado INTEGER, data TEXT, por TEXT, canal TEXT, tecnico TEXT, equipe TEXT);
      CREATE TABLE transferencias (chamado INTEGER, tipo TEXT, de TEXT, para TEXT, data TEXT, horas REAL);`);
    const insertInto = (table: string) =>
      db.prepare(`INSERT INTO ${table} VALUES (${cols.map(() => "?").join(", ")})`);
    const insert = insertInto("chamados");
    const ref = dataset?.referenceDate ?? new Date().toISOString();
    const cell = (v: unknown): LocalCell =>
      v == null || typeof v === "number" || typeof v === "string"
        ? ((v ?? null) as LocalCell)
        : String(v);
    const mode = readTimeMode();
    const hop = db.prepare("INSERT INTO transferencias VALUES (?, ?, ?, ?, ?, ?)");
    db.exec("BEGIN");
    for (const t of tickets) {
      insert.run(
        ...LOCAL_COLUMNS.map((c) => c.get(t, ref, mode)),
        ...extras.map((k) => cell(t.extra?.[k])),
      );
      for (const h of t.hops ?? []) hop.run(t.id, h.kind, h.from, h.to, localTime(h.at), h.hours);
    }
    const clients = clientScope(dataset);
    const extra = insertInto("chamados_sem_atendente");
    for (const t of clients.extra)
      extra.run(...LOCAL_COLUMNS.map((c) => c.get(t, ref, mode)), ...extras.map(() => null));
    const hide = db.prepare("INSERT INTO clientes_ocultos VALUES (?)");
    for (const c of clients.hidden) hide.run(c);
    const charge = db.prepare("INSERT INTO cobrancas VALUES (?, ?, ?, ?, ?, ?)");
    for (const c of getDb()
      .prepare(
        "SELECT ticket_id, created_at, actor_label, channel, technician, team FROM ticket_charges",
      )
      .all() as Record<string, string | number | null>[])
      charge.run(
        c.ticket_id,
        localTime(String(c.created_at)),
        c.actor_label,
        c.channel,
        c.technician,
        c.team,
      );
    db.exec(`COMMIT;
      CREATE INDEX chamados_abertura ON chamados(abertura);
      CREATE INDEX chamados_tecnico ON chamados(tecnico);
      CREATE INDEX chamados_id ON chamados(id);
      CREATE INDEX transferencias_chamado ON transferencias(chamado);`);
    db.close();
    renameSync(tmp, file());
  } catch (e) {
    try {
      db.close();
    } catch {
      /* já fechado */
    }
    rmSync(tmp, { force: true });
    throw e;
  }
  const info: LocalInfo = {
    tickets: tickets.length,
    extras,
    syncedAt: dataset?.syncedAt ?? null,
    first: localTime(
      tickets.reduce<string | null>((m, t) => (!m || t.openedAt < m ? t.openedAt : m), null),
    ),
    has: {
      history: tickets.some((t) => t.pendingHours != null),
      replies: tickets.some((t) => t.replies != null),
      reopenings: tickets.some((t) => t.reopened != null),
    },
  };
  built = { stamp, info };
  results.clear();
  inFlight.clear();
  return info;
}

/** Colunas de filtro da tabela, na ordem usada pela consulta filtrada. */
const FILTERS: [column: string, param: ParamName][] = [
  ["equipe", "equipe"],
  ["tecnico", "tecnico"],
  ["categoria", "categoria"],
  ["cliente", "cliente"],
  ["prioridade", "prioridade"],
  ["tipo", "tipo"],
  ["localizacao", "localizacao"],
];

/*
 * Executado no processo da consulta (texto puro: não passa pelo empacotador). Cria as visões
 * filtradas, as funções auxiliares e só então bloqueia qualquer escrita.
 */
const WORKER = String.raw`
const { DatabaseSync } = require("node:sqlite");
const reply = (o) => process.stdout.write(JSON.stringify(o));
try {
  const w = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const db = new DatabaseSync(w.file, { readOnly: true });
  db.exec("PRAGMA temp_store = MEMORY; PRAGMA hard_heap_limit = 268435456;");
  const f = w.filters.map(([c]) => c);
  db.exec("CREATE TEMP TABLE _filtro (ini, fim, ini_ant, fim_ant, meses" + f.map((c) => ", " + c).join("") + ")");
  db.prepare("INSERT INTO _filtro VALUES (" + Array(5 + f.length).fill("?").join(", ") + ")")
    .run(w.range[0], w.range[1], w.range[2], w.range[3], w.months, ...w.filters.map(([, v]) => v));
  const cond = (cols) => cols.map((c) => " AND (f." + c + " IS NULL OR c." + c + " = f." + c + ")").join("");
  // análises de clientes: com os chamados sem técnico, sem a própria empresa e os não identificados
  const todos = "(SELECT * FROM main.chamados UNION ALL SELECT * FROM main.chamados_sem_atendente)";
  const viewClientes = (name, where) => db.exec("CREATE TEMP VIEW " + name + " AS SELECT c.* FROM " + todos + " c, temp._filtro f WHERE " + where + " AND c.cliente NOT IN (SELECT cliente FROM main.clientes_ocultos)");
  const view = (name, where) => db.exec("CREATE TEMP VIEW " + name + " AS SELECT c.* FROM main.chamados c, temp._filtro f WHERE " + where);
  // meses alternados deixam buracos só no período atual; o anterior é sempre contínuo
  const atual = "c.abertura BETWEEN f.ini AND f.fim AND (f.meses IS NULL OR instr(f.meses, c.mes) > 0)";
  const anterior = "c.abertura BETWEEN f.ini_ant AND f.fim_ant";
  view("chamados_filtrados", atual + cond(f));
  view("chamados_anterior", anterior + cond(f));
  view("chamados_sem_periodo", "1 = 1" + cond(f));
  viewClientes("clientes_filtrados", atual + cond(f));
  viewClientes("clientes_anterior", anterior + cond(f));
  viewClientes("clientes_sem_periodo", "1 = 1" + cond(f));
  // base da parte de cada categoria no total: todos os filtros, menos a categoria
  const semCategoria = cond(f.filter((c) => c !== "categoria"));
  view("chamados_filtrados_sem_categoria", atual + semCategoria);
  view("chamados_anterior_sem_categoria", anterior + semCategoria);
  const compara = w.range[2] != null;

  const p2 = (n) => String(n).padStart(2, "0");
  const parts = (v) => { const m = String(v ?? "").match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/); return m ? m.slice(1).map((x) => Number(x || 0)) : null; };
  const utc = (v) => { const p = parts(v); return p ? Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]) : null; };
  const now = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
  const dur = (s) => { if (s == null) return null; s = Math.max(0, Math.round(Number(s))); return Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h " + Math.floor((s % 3600) / 60) + "m"; };
  const pick = (i) => (v) => { const p = parts(v); return p ? p[i] : null; };
  const MONTHS = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
  const fns = {
    duracao: (s) => dur(s),
    // sem período anterior (ex.: "Todo o período"), só o valor atual
    comparar: (a, b) => (a == null && b == null ? null : compara ? (a ?? 0) + "x" + (b ?? 0) : (b ?? 0)),
    comparar_tempo: (a, b) => (b == null ? null : compara && a != null ? dur(a) + " x " + dur(b) : dur(b)),
    comparar_pct: (a, b) => { const f = (n) => Math.round(n * 10) / 10 + "%"; return b == null ? null : compara && a != null ? f(a) + " x " + f(b) : f(b); },
    tendencia: (a, b) => { if (!compara || a == null || b == null || !a) return null; const p = ((b - a) / a) * 100; return Math.abs(p) < 1 ? "Estável" : p < 0 ? "Melhorou" : "Piorou"; },
    now, curdate: () => now().slice(0, 10),
    year: pick(0), month: pick(1), day: pick(2), hour: pick(3), minute: pick(4),
    weekday: (v) => { const t = utc(v); return t == null ? null : (new Date(t).getUTCDay() + 6) % 7; },
    datediff: (a, b) => { const x = utc(String(a ?? "").slice(0, 10)), y = utc(String(b ?? "").slice(0, 10)); return x == null || y == null ? null : Math.round((x - y) / 864e5); },
    date_format: (v, fmt) => { const p = parts(v); if (!p) return null; const y = p[0];
      const map = { Y: String(y), y: String(y).slice(2), m: p2(p[1]), c: String(p[1]), d: p2(p[2]), e: String(p[2]), H: p2(p[3]), i: p2(p[4]), s: p2(p[5]), S: p2(p[5]), M: MONTHS[p[1] - 1], b: MONTHS[p[1] - 1].slice(0, 3), T: p2(p[3]) + ":" + p2(p[4]) + ":" + p2(p[5]), "%": "%" };
      return String(fmt).replace(/%(.)/g, (m, k) => map[k] ?? m); },
  };
  for (const [name, fn] of Object.entries(fns)) db.function(name, fn);
  db.exec("PRAGMA query_only = ON;");

  const stmt = db.prepare(w.sql);
  const columns = stmt.columns ? stmt.columns().map((c) => c.name) : null;
  const rows = []; let total = 0;
  for (const r of stmt.iterate(...w.values)) {
    total++;
    if (rows.length < w.maxRows) rows.push({ ...r });
    else if (total > w.maxRows * 20) break;
  }
  reply({ ok: true, columns: columns ?? Object.keys(rows[0] ?? {}), rows, total });
} catch (e) {
  reply({ ok: false, error: String((e && e.message) || e) });
}`;

export interface LocalResult {
  columns: string[];
  rows: Record<string, LocalCell>[];
  truncated: boolean;
  totalRows: number;
  elapsedMs: number;
  /** Como os tempos foram contados (null = a consulta não mostra tempos). */
  timeNote: string | null;
  /** A consulta compara períodos, mas não há período anterior: variações e indicadores vazios. */
  noPrevious: boolean;
  /** Período em andamento: com quais dias ele foi comparado (null = período completo). */
  partialNote: string | null;
}

type WorkerReply =
  | { ok: true; columns: string[]; rows: Record<string, unknown>[]; total: number }
  | { ok: false; error: string };

/** Resposta máxima de uma consulta (evita tabelas gigantes na memória do painel). */
const MAX_REPLY = 30 * 1024 * 1024;

function runWorker(data: unknown): Promise<WorkerReply> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--no-warnings", "--max-old-space-size=256", "-e", WORKER],
      // sem as variáveis do painel (chaves e senhas não chegam a este processo)
      { env: {}, stdio: ["pipe", "pipe", "ignore"] },
    );
    let done = false;
    let size = 0;
    const chunks: Buffer[] = [];
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      fn();
    };
    const fail = (message: string) => finish(() => reject(new Error(message)));
    const timer = setTimeout(
      () =>
        fail(
          `A consulta passou de ${LOCAL_TIMEOUT_MS / 1000} s e foi interrompida. Filtre por período ou agrupe os dados.`,
        ),
      LOCAL_TIMEOUT_MS,
    );
    child.stdout.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_REPLY) fail("O resultado é grande demais. Agrupe os dados ou use LIMIT.");
      else chunks.push(c);
    });
    child.once("error", () => fail("Não foi possível iniciar a consulta."));
    child.once("close", () => {
      if (done) return;
      try {
        const reply = JSON.parse(Buffer.concat(chunks).toString("utf8")) as WorkerReply;
        finish(() => resolve(reply));
      } catch {
        fail("A consulta foi interrompida, provavelmente por usar memória demais.");
      }
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(JSON.stringify(data));
  });
}

// no máximo 4 consultas ao mesmo tempo (um painel pode ter vários gráficos)
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 4) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** Resultados recentes, para abrir o mesmo painel várias vezes sem refazer as contas. */
const results = new Map<string, { at: number; value: LocalResult }>();
const CACHE_MS = 60_000;
/** Consultas em andamento: pedidos iguais ao mesmo tempo esperam o mesmo processo. */
const inFlight = new Map<string, Promise<LocalResult>>();

/** Início e fim do período anterior, com as mesmas regras dos indicadores da tela. */
function previousPeriod(
  ini: string,
  fim: string,
  months: string[] | null,
  today: string,
): [string, string] {
  if (months) {
    const before = previousPeriodFilters({ ...EMPTY_FILTERS, months }, today)!;
    const p = paramsFromFilters(before, []);
    return [p.inicio!, p.fim!];
  }
  const p = previousRange(ini, fim, today);
  return [`${p.start} 00:00:00`, `${p.end} 23:59:59`];
}

export async function runLocalQuery(
  input: string,
  params: Partial<DashboardParams> = {},
): Promise<LocalResult> {
  const check = checkLocalSql(input);
  if (!check.ok) throw new Error(check.error);
  const mode = readTimeMode();
  const { first, syncedAt } = ensureLocalDb();
  const copy = built!;
  const bound = bindParams(check.sql, params);
  const ini = params.inicio ?? "1900-01-01 00:00:00";
  const fim = params.fim ?? "2999-12-31 23:59:59";
  const all = ini.startsWith("1900") && fim.startsWith("2999");
  const months = params.meses?.length ? Array.from(new Set(params.meses)).sort() : null;
  // o mês em andamento vai até a última carga: depois dela não há chamados
  const today = localTime(syncedAt ?? new Date().toISOString())!.slice(0, 10);
  // sem chamados antes do período ("Todo o período" ou o início dos dados) não há com o que comparar
  const prev = all || !first || first >= ini ? null : previousPeriod(ini, fim, months, today);
  const range = months ? null : { start: ini.slice(0, 10), end: fim.slice(0, 10) };
  const partial =
    prev && comparesPeriods(check.sql) && periodInProgress({ months: months ?? [], range }, today)
      ? partialNote({ start: prev[0].slice(0, 10), end: prev[1].slice(0, 10) })
      : null;
  const data = {
    file: file(),
    sql: bound.sql,
    values: bound.values,
    range: [ini, fim, prev?.[0] ?? null, prev?.[1] ?? null],
    months: months?.join(",") ?? null,
    filters: FILTERS.map(([c, p]) => [c, params[p] ?? null]),
    maxRows: LOCAL_MAX_ROWS,
  };
  // a versão dos dados faz parte da chave: resultado antigo nunca responde por dados novos
  const key = JSON.stringify([copy.stamp, data]);
  const hit = results.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const same = inFlight.get(key);
  if (same) return same;
  const job = execute(data, check.sql, mode, {
    noPrevious: !prev && comparesPeriods(check.sql),
    partialNote: partial,
  });
  inFlight.set(key, job);
  try {
    const value = await job;
    // a cópia foi refeita durante a consulta: entrega o resultado, mas não o guarda
    if (built === copy) {
      if (results.size > 200) results.clear();
      results.set(key, { at: Date.now(), value });
    }
    return value;
  } finally {
    // com erro também sai da lista, para a próxima tentativa rodar de novo
    if (inFlight.get(key) === job) inFlight.delete(key);
  }
}

async function execute(
  data: object,
  sql: string,
  mode: TimeMode,
  notes: Pick<LocalResult, "noPrevious" | "partialNote">,
): Promise<LocalResult> {
  const started = Date.now();
  const reply = await slot(() => runWorker(data));
  if (!reply.ok) throw new Error(explainLocalError(reply.error, sql));
  return {
    columns: reply.columns,
    rows: reply.rows.map((r) =>
      Object.fromEntries(
        reply.columns.map((c) => {
          const v = r[c];
          return [
            c,
            v == null || typeof v === "string" || typeof v === "number"
              ? ((v ?? null) as LocalCell)
              : String(v),
          ];
        }),
      ),
    ),
    truncated: reply.total > reply.rows.length,
    totalRows: reply.total,
    elapsedMs: Date.now() - started,
    timeNote: timeNote(sql, mode),
    ...notes,
  };
}
