import { priorityLabel, typeLabel } from "./ticket-fields";
/**
 * Fontes JSON externas (ex.: plugin PowerDash do GLPI:
 * /plugins/powerdash/front/ajax/graphic.json.php?token=...).
 *
 * Formatos aceitos:
 *  - { name, comment, data: [ {coluna: valor, ...}, ... ] }   (PowerDash)
 *  - { rows | items | results: [ ... ] }
 *  - [ {coluna: valor, ...}, ... ]
 */

export type JsonCell = string | number | boolean | null;

export interface JsonTable {
  name: string | null;
  comment: string | null;
  columns: string[];
  rows: Record<string, JsonCell>[];
}

export const JSON_MAX_ROWS = 1000;
export const JSON_MAX_BYTES = 5 * 1024 * 1024;

function toCell(v: unknown): JsonCell {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  return JSON.stringify(v);
}

/** Converte a resposta em tabela (colunas na ordem de aparição). */
export function normalizeJsonPayload(payload: unknown, maxRows = JSON_MAX_ROWS): JsonTable {
  let name: string | null = null;
  let comment: string | null = null;
  let list: unknown = payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const o = payload as Record<string, unknown>;
    name = typeof o.name === "string" ? o.name : typeof o.title === "string" ? o.title : null;
    comment = typeof o.comment === "string" && o.comment.trim() ? o.comment : null;
    list = o.data ?? o.rows ?? o.items ?? o.results;
  }
  if (!Array.isArray(list)) {
    // Avisos devolvidos pela fonte (ex.: PowerDash: {"Warning":"JSON não encontrado"})
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
      const o = payload as Record<string, unknown>;
      const msg = [o.Warning, o.warning, o.error, o.Error, o.message, o.erro].find(
        (v) => typeof v === "string" && v.trim(),
      );
      if (msg) {
        throw new Error(
          `A fonte respondeu: “${String(msg).trim()}”. Verifique no PowerDash se o gráfico está publicado como JSON e copie o link (com o token) novamente.`,
        );
      }
    }
    throw new Error('Formato não reconhecido: esperava uma lista de linhas (ex.: campo "data").');
  }
  const columns: string[] = [];
  const rows = list.slice(0, maxRows).map((item) => {
    const row: Record<string, JsonCell> = {};
    if (item && typeof item === "object" && !Array.isArray(item)) {
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        if (!columns.includes(k)) columns.push(k);
        row[k] = toCell(v);
      }
    } else {
      if (!columns.includes("valor")) columns.push("valor");
      row.valor = toCell(item);
    }
    return row;
  });
  return { name, comment, columns, rows };
}

/**
 * Número a partir de valores como 12, "12", "19.86%", "1.234,5".
 * Retorna null quando não é numérico.
 */
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/%$/, "").trim();
  if (!s || !/^[-+]?[\d.,]+$/.test(s)) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const ID_LIST = /^\s*#?\d{2,9}(\s*[,;\s]\s*#?\d{2,9})*\s*$/;
const TICKET_NAME = /(ticket|chamado|^id$|_id$|^n[ºo°]?$|numero)/i;
/** Nomes de colunas de contagem/medida, que nunca são números de chamado. */
const MEASURE_NAME =
  /(total|qtd|quant|count|soma|sum|pct|percent|media|média|tempo|horas|minutos|atendidos|solucionados|pendentes_\w*$|abertos|fechados)/i;

/** Extrai números de chamado de uma célula ("34202, 34204" → [34202, 34204]). */
export function parseTicketIds(v: unknown): number[] {
  if (typeof v === "number") return Number.isInteger(v) && v > 0 ? [v] : [];
  if (typeof v !== "string" || !ID_LIST.test(v)) return [];
  return v
    .split(/[,;\s]+/)
    .map((p) => Number(p.replace("#", "")))
    .filter((n) => Number.isInteger(n) && n > 0);
}

/**
 * Colunas que contêm números de chamado: o nome sugere chamado/ticket/id e
 * os valores preenchidos são listas de IDs (textos como "Nenhum" são ignorados).
 */
export function detectTicketColumns(table: {
  columns: string[];
  rows: Record<string, unknown>[];
}): string[] {
  return table.columns.filter((c) => {
    const values = table.rows.map((r) => r[c]).filter((v) => v != null && v !== "");
    if (!values.length) return false;
    const empty = /^(nenhum|nenhuma|-|—|n\/a|sem chamados?)$/i;
    const withIds = values.filter((v) => parseTicketIds(v).length > 0);
    const others = values.filter(
      (v) => !parseTicketIds(v).length && !(typeof v === "string" && empty.test(v.trim())),
    );
    if (!withIds.length || others.length) return false;
    // listas como "30201, 30217" (ou "#30201") são números de chamado, qualquer que seja o nome da coluna
    const hasList = withIds.some(
      (v) => typeof v === "string" && (/[,;]/.test(v) || v.trim().startsWith("#")),
    );
    if (hasList) return true;
    // números isolados: só pelo nome (evita confundir contagens com chamados)
    // "chamados: 49" é uma quantidade; "chamado: 49" é um número de chamado
    if (/^(chamados|tickets)$/i.test(c.trim())) return false;
    if (MEASURE_NAME.test(c) && !/^tickets?_|ids?$/i.test(c)) return false;
    return TICKET_NAME.test(c);
  });
}

/** Valida a URL da fonte (somente http/https). */
export function validateJsonUrl(
  input: string,
): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: "URL inválida." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return { ok: false, error: "Use uma URL HTTP ou HTTPS." };
  if (url.username || url.password)
    return { ok: false, error: "Não inclua usuário e senha na URL." };
  return { ok: true, url };
}

/** URL sem o valor do token, para exibir e registrar com segurança. */
export function maskUrl(input: string): string {
  try {
    const u = new URL(input);
    for (const k of Array.from(u.searchParams.keys())) {
      if (/token|key|secret|senha|password|auth/i.test(k)) u.searchParams.set(k, "•••");
    }
    return decodeURIComponent(u.toString());
  } catch {
    return input;
  }
}

// ---------------------------------------------------------------------------
// Biblioteca de fontes e combinação
// ---------------------------------------------------------------------------

export interface JsonSourceEntry {
  id: string;
  name: string;
  url: string;
  /** Equipe a que a fonte pertence (ex.: JSON de um técnico). Usada pelo filtro de equipe. */
  team?: string | null;
}

const foldTeam = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Mantém só as fontes da equipe filtrada; fontes sem equipe definida continuam. */
export function sourcesForTeam<T extends { team?: string | null }>(
  entries: T[],
  team: string | null | undefined,
) {
  if (!team) return { entries, applied: false };
  const withTeam = entries.filter((e) => e.team);
  if (!withTeam.length) return { entries, applied: false };
  const want = foldTeam(team);
  return { entries: entries.filter((e) => !e.team || foldTeam(e.team) === want), applied: true };
}

/** Colunas numéricas (em ordem) de uma tabela. */
export function numericColumns(t: {
  columns: string[];
  rows: Record<string, JsonCell>[];
}): string[] {
  return t.columns.filter(
    (c) =>
      t.rows.some((r) => r[c] != null && r[c] !== "") &&
      t.rows.every((r) => r[c] == null || r[c] === "" || toNumber(r[c]) != null),
  );
}

/**
 * Combina fontes de mesmo formato (ex.: um JSON do PowerDash por técnico):
 * usa a primeira coluna não numérica como rótulo e a N-ésima coluna numérica
 * de cada fonte como série (nome da série = nome da fonte).
 */
export function combineTables(
  sources: { name: string; table: JsonTable }[],
  valueIndex = 0,
): JsonTable {
  const labelOf = (t: JsonTable) =>
    t.columns.find((c) => !numericColumns(t).includes(c)) ?? t.columns[0];
  const first = sources[0]?.table;
  const labelCol = first ? labelOf(first) : "rótulo";
  const order: string[] = [];
  const byLabel = new Map<string, Record<string, JsonCell>>();
  const seriesNames: string[] = [];
  for (const { name, table } of sources) {
    let series = name || "Fonte";
    while (seriesNames.includes(series)) series += " ";
    seriesNames.push(series);
    const lc = labelOf(table);
    const vc = numericColumns(table)[valueIndex];
    for (const r of table.rows) {
      const label = String(r[lc] ?? "");
      if (!byLabel.has(label)) {
        byLabel.set(label, { [labelCol]: label });
        order.push(label);
      }
      byLabel.get(label)![series] = vc ? toNumber(r[vc]) : null;
    }
  }
  return {
    name: sources.map((s) => s.name).join(" × "),
    comment: null,
    columns: [labelCol, ...seriesNames],
    rows: order.map((l) => byLabel.get(l)!),
  };
}

// ---------------------------------------------------------------------------
// Filtros do painel aplicados a tabelas (JSON)
// ---------------------------------------------------------------------------

const fold = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Nomes de coluna de equipe (pt-BR, pt-PT e inglês): equipe, equipa, grupo, setor, fila, área, time, team, group. */
const TEAM_COL = /(equipe|equipa|grupo|team|group|setor|fila|^[aá]rea|^time$|^times?_)/i;
const TECHNICIAN_COL = /(t[eé]cnico|technician|atribu[ií]do|respons[aá]vel|analista)/i;
export const isTechnicianColumn = (c: string) => TECHNICIAN_COL.test(c);
const CATEGORY_COL = /(categoria|category)/i;
const PRIORITY_COL = /(prioridade|priority)/i;
const TYPE_COL = /^(tipo|type)(_chamado)?$/i;
const LOCATION_COL = /(localiza|location|^local$)/i;
const CLIENT_COL = /(cliente|entidade|client|entity|empresa|unidade|filial|loja)/i;
const PERIOD_COL =
  /(semana|data|dia|mes|mês|periodo|período|date|week|month|abertura|competencia)/i;

const MONTHS: Record<string, number> = {
  jan: 1,
  fev: 2,
  mar: 3,
  abr: 4,
  mai: 5,
  jun: 6,
  jul: 7,
  ago: 8,
  set: 9,
  out: 10,
  nov: 11,
  dez: 12,
};
const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

/** Interpreta datas/períodos em texto como intervalo AAAA-MM-DD (inclusive). */
export function parsePeriodCell(v: unknown): { start: string; end: string } | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const br = Array.from(s.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g)).map((m) => {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  });
  if (br.length) return { start: br[0], end: br[br.length - 1] };
  const iso = Array.from(s.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)).map(
    (m) => `${m[1]}-${m[2]}-${m[3]}`,
  );
  if (iso.length) return { start: iso[0], end: iso[iso.length - 1] };
  const ym = s.match(/^(\d{4})-(\d{2})$/);
  const my = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (ym || my) {
    const y = Number(ym ? ym[1] : my![2]);
    const m = Number(ym ? ym[2] : my![1]);
    return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
  }
  const mon = fold(s).match(/^([a-z]{3})[a-z]*[/ -]+(\d{2,4})$/);
  if (mon && MONTHS[mon[1]]) {
    const y = mon[2].length === 2 ? 2000 + Number(mon[2]) : Number(mon[2]);
    const m = MONTHS[mon[1]];
    return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
  }
  return null;
}

export interface TableFilter {
  /** AAAA-MM-DD */
  start?: string | null;
  end?: string | null;
  team?: string | null;
  technician?: string | null;
  category?: string | null;
  client?: string | null;
  priority?: string | null;
  type?: string | null;
  location?: string | null;
}

type TableLike = { columns: string[]; rows: Record<string, JsonCell>[] };

/** Primeira coluna de texto cujo nome combina com o filtro. */
function textColumn(table: TableLike, re: RegExp): string | undefined {
  const named = table.columns.filter((c) => re.test(c));
  if (!named.length) return undefined;
  const numeric = numericColumns({ columns: named, rows: table.rows });
  return named.find((c) => !numeric.includes(c));
}

/** Valores que a fonte oferece para os filtros do painel (úteis sem chamados carregados). */
export interface FilterValues {
  teams: string[];
  people: { technician: string; team: string | null }[];
  categories: string[];
  clients: string[];
}

export function filterValuesOf(table: TableLike): FilterValues {
  const LIMIT = 300;
  const cols = {
    team: textColumn(table, TEAM_COL),
    technician: textColumn(table, TECHNICIAN_COL),
    category: textColumn(table, CATEGORY_COL),
    client: textColumn(table, CLIENT_COL),
  };
  const text = (r: Record<string, JsonCell>, c: string | undefined) =>
    c && r[c] != null ? String(r[c]).trim() : "";
  const distinct = (c: string | undefined) => {
    const set = new Set(table.rows.map((r) => text(r, c)).filter(Boolean));
    return set.size <= LIMIT ? Array.from(set) : [];
  };
  const people = new Map<string, { technician: string; team: string | null }>();
  for (const r of table.rows) {
    const technician = text(r, cols.technician);
    if (technician && people.size < LIMIT)
      people.set(`${technician}|${text(r, cols.team)}`, {
        technician,
        team: text(r, cols.team) || null,
      });
  }
  return {
    teams: distinct(cols.team),
    people: Array.from(people.values()),
    categories: distinct(cols.category),
    clients: distinct(cols.client),
  };
}

export interface FilterOutcome<T> {
  table: T;
  /** Filtros aplicados (com a coluna usada). */
  applied: string[];
  /** Filtros ativos no painel que esta fonte não permite aplicar. */
  ignored: string[];
}

/**
 * Recorta as linhas pelos filtros do painel quando a tabela tem colunas
 * reconhecíveis de período (data/semana/mês), equipe, técnico, categoria ou cliente.
 */
export function filterTable<T extends { columns: string[]; rows: Record<string, JsonCell>[] }>(
  table: T,
  f: TableFilter,
): FilterOutcome<T> {
  const applied: string[] = [];
  const ignored: string[] = [];
  let rows = table.rows;
  const periodCol = table.columns.find(
    (c) => PERIOD_COL.test(c) && rows.some((r) => parsePeriodCell(r[c])),
  );
  const hasPeriod =
    !!(f.start || f.end) && !(f.start?.startsWith("1900") && f.end?.startsWith("2999"));
  if (hasPeriod) {
    if (periodCol) {
      const s = (f.start ?? "0000-01-01").slice(0, 10);
      const e = (f.end ?? "9999-12-31").slice(0, 10);
      rows = rows.filter((r) => {
        const p = parsePeriodCell(r[periodCol]);
        return !p || (p.end >= s && p.start <= e);
      });
      applied.push(`período (${periodCol})`);
    } else ignored.push("período");
  }
  for (const [value, re, label, toLabel] of [
    [f.team, TEAM_COL, "equipe"],
    [f.technician, TECHNICIAN_COL, "técnico"],
    [f.category, CATEGORY_COL, "categoria"],
    [f.client, CLIENT_COL, "cliente"],
    [f.priority, PRIORITY_COL, "prioridade", priorityLabel],
    [f.type, TYPE_COL, "tipo", typeLabel],
    [f.location, LOCATION_COL, "localização"],
  ] as [string | null | undefined, RegExp, string, ((v: unknown) => string | null)?][]) {
    if (!value) continue;
    // prioridade e tipo podem vir como número do GLPI
    const col = toLabel ? table.columns.find((c) => re.test(c)) : textColumn(table, re);
    if (!col) {
      ignored.push(label);
      continue;
    }
    const want = fold(value);
    if (toLabel) {
      rows = rows.filter((r) => fold(toLabel(r[col]) ?? "") === want);
      applied.push(`${label} (${col})`);
      continue;
    }
    rows = rows.filter(
      (r) =>
        fold(r[col]) === want ||
        fold(r[col])
          .split(/\s*[,;/]\s*/)
          .includes(want),
    );
    applied.push(`${label} (${col})`);
  }
  return { table: { ...table, rows }, applied, ignored };
}

export type KpiMode = "count" | "sum" | "avg" | "first" | "last";

export const KPI_MODE_LABELS: Record<KpiMode, string> = {
  count: "Contar linhas",
  sum: "Soma das linhas",
  avg: "Média das linhas",
  first: "Primeira linha",
  last: "Última linha",
};

/** Valor de um indicador a partir de uma coluna da tabela. */
export function kpiValue(
  rows: Record<string, JsonCell>[],
  column: string,
  mode: KpiMode,
): number | null {
  if (mode === "count") return rows.length;
  const nums = rows.map((r) => toNumber(r[column]));
  const valid = nums.filter((n): n is number => n != null);
  if (!valid.length) return null;
  if (mode === "first") return nums.find((n) => n != null) ?? null;
  if (mode === "last") return [...nums].reverse().find((n) => n != null) ?? null;
  const sum = valid.reduce((a, b) => a + b, 0);
  return mode === "avg" ? sum / valid.length : sum;
}

// ---------------------------------------------------------------------------
// Quadrados do resumo executivo alimentados por fontes JSON
// ---------------------------------------------------------------------------

export const SUMMARY_KPI_KEYS = [
  "total",
  "slaPct",
  "avgSolution",
  "avgFirstResponse",
  "open",
  "late",
  "reopenPct",
  "reopened",
] as const;
export type SummaryKpiKey = (typeof SUMMARY_KPI_KEYS)[number];

export const SUMMARY_KPI_LABELS: Record<SummaryKpiKey, string> = {
  total: "Chamados",
  slaPct: "Dentro do SLA",
  avgSolution: "Solução média",
  avgFirstResponse: "1ª resposta média",
  open: "Em aberto",
  late: "Fora do SLA",
  reopenPct: "% Reabertura",
  reopened: "Reabertos",
};

export interface KpiSourceItem {
  key: SummaryKpiKey;
  sourceId: string;
  /** Coluna com o valor do quadrado. */
  valueColumn: string;
  /** Coluna com o valor do período anterior (para a variação). */
  previousColumn?: string | null;
  /** Como resumir quando houver várias linhas (padrão: primeira linha). */
  mode?: KpiMode;
}

export interface KpiSourceValue {
  value: number | null;
  previous: number | null;
  sourceName: string;
  /** O filtro de período do painel foi aplicado (a fonte tem coluna de data). */
  periodApplied?: boolean;
  /** Há período escolhido no painel. */
  periodActive?: boolean;
  /** Outros filtros ativos que a fonte não permite aplicar. */
  ignored?: string[];
  /** Fonte excluída pelo filtro de equipe (equipe cadastrada na fonte). */
  hiddenByTeam?: boolean;
  error?: string;
  /** A última atualização falhou: `value` é o último valor válido e este é o motivo. */
  staleError?: string;
}

/**
 * Junta a resposta nova com a anterior (mesmos filtros): quando uma fonte falha,
 * mantém o último valor válido na tela e guarda o motivo da falha.
 */
export function keepLastValidKpis(
  previous: Partial<Record<SummaryKpiKey, KpiSourceValue>> | undefined,
  next: Partial<Record<SummaryKpiKey, KpiSourceValue>>,
): Partial<Record<SummaryKpiKey, KpiSourceValue>> {
  const out = { ...next };
  for (const key of Object.keys(next) as SummaryKpiKey[]) {
    const cur = next[key]!;
    const old = previous?.[key];
    if (cur.error && old && !old.error && old.value != null && old.sourceName === cur.sourceName)
      out[key] = { ...old, staleError: cur.error };
  }
  return out;
}

const COLUMN_WORDS: Record<string, string> = {
  variacao: "variação",
  resolucao: "resolução",
  localizacao: "localização",
  situacao: "situação",
  solucao: "solução",
  tecnico: "técnico",
  equipa: "equipe",
  media: "média",
  medio: "médio",
  nao: "não",
  posicao: "posição",
  ate: "até",
  transferencia: "transferência",
  transferencias: "transferências",
  sla: "SLA",
  numeros: "números",
  numero: "número",
  titulo: "título",
  mao: "mão",
  mes: "mês",
  periodo: "período",
  resp: "resposta",
  pct: "(%)",
};

/** Nome de coluna para exibição: "variacao_resp_media_pct" → "Variação resposta média (%)". */
export function prettyColumn(c: string): string {
  const text = c
    .replace(/_/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => COLUMN_WORDS[w.toLowerCase()] ?? w)
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Valor especial: o quadrado conta as linhas (ex.: um chamado por linha). */
export const COUNT_ROWS = "__count__";
/** Valor especial: variação calculada no período anterior de mesmo tamanho (pela coluna de data). */
export const AUTO_PREVIOUS = "__auto__";

/** Período imediatamente anterior: mesmos meses de calendário ou o mesmo número de dias (AAAA-MM-DD). */
export function previousRange(start: string, end: string): { start: string; end: string } {
  // meses inteiros (ex.: 01/11 a 30/11): compara com os meses de calendário anteriores
  const [sy, sm, sd] = start.slice(0, 10).split("-").map(Number);
  const [ey, em, ed] = end.slice(0, 10).split("-").map(Number);
  if (sd === 1 && ed === new Date(Date.UTC(ey, em, 0)).getUTCDate()) {
    const months = (ey - sy) * 12 + (em - sm) + 1;
    const ps = new Date(Date.UTC(sy, sm - 1 - months, 1));
    const pe = new Date(Date.UTC(sy, sm - 1, 0));
    return { start: ps.toISOString().slice(0, 10), end: pe.toISOString().slice(0, 10) };
  }
  const d = (x: string) => new Date(`${x.slice(0, 10)}T12:00:00Z`);
  const days = Math.round((d(end).getTime() - d(start).getTime()) / 86_400_000) + 1;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return {
    start: iso(d(start).getTime() - days * 86_400_000),
    end: iso(d(start).getTime() - 86_400_000),
  };
}

/** Coluna de data/período encontrada na tabela (ou null). */
export function periodColumnOf(table: {
  columns: string[];
  rows: Record<string, JsonCell>[];
}): string | null {
  const re = /(semana|data|dia|mes|mês|periodo|período|date|week|month|abertura|competencia)/i;
  return (
    table.columns.find((c) => re.test(c) && table.rows.some((r) => parsePeriodCell(r[c]))) ?? null
  );
}

/**
 * Valor de um quadrado a partir de uma tabela, já recortada pelos filtros do painel.
 * Contagem (COUNT_ROWS) com variação automática compara com o período anterior de mesmo tamanho.
 */
export function computeKpiFromTable(
  table: { columns: string[]; rows: Record<string, JsonCell>[] },
  item: { valueColumn: string; previousColumn?: string | null; mode?: KpiMode },
  f: TableFilter,
): {
  value: number | null;
  previous: number | null;
  periodApplied: boolean;
  periodActive: boolean;
  /** Filtros ativos que a fonte não permite aplicar (além do período). */
  ignored: string[];
} {
  const periodActive =
    !!(f.start || f.end) && !(f.start?.startsWith("1900") && f.end?.startsWith("2999"));
  const cur = filterTable(table, f);
  const periodApplied = cur.applied.some((a) => a.startsWith("período"));
  const counting = item.valueColumn === COUNT_ROWS;
  const mode: KpiMode = counting ? "count" : (item.mode ?? "first");
  const value = kpiValue(cur.table.rows, item.valueColumn, mode);
  let previous: number | null = null;
  if (item.previousColumn === AUTO_PREVIOUS) {
    if (periodActive && periodApplied && f.start && f.end) {
      const p = previousRange(f.start, f.end);
      previous = kpiValue(
        filterTable(table, { ...f, start: p.start, end: p.end }).table.rows,
        item.valueColumn,
        mode,
      );
    }
  } else if (item.previousColumn) {
    previous = kpiValue(cur.table.rows, item.previousColumn, mode);
  }
  const ignored = cur.ignored.filter((x) => x !== "período");
  return { value, previous, periodApplied, periodActive, ignored };
}

// ---------------------------------------------------------------------------
// Tabela comparativa: a fonte traz uma linha por chamado e o painel agrupa,
// calcula as médias e compara o período escolhido com o anterior.
// ---------------------------------------------------------------------------

export interface CompareSpec {
  /** Colunas de agrupamento (vazio = colunas de texto, exceto a data). */
  groupBy?: string[];
  /** Coluna com o número do chamado (contagem sem repetir). Vazio = automático. */
  countColumn?: string | null;
}

/** Colunas em segundos, exibidas como "1d 2h 3m". */
const SECONDS_COL = /(^seg_|_seg$|segundos|seconds?$|_secs?$)/i;

export function formatDuration(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/**
 * A fonte traz uma linha por chamado (número do chamado + data + tempos em segundos)?
 * Nesse caso o painel agrupa automaticamente em vez de listar chamado por chamado.
 */
export function isPerTicketTable(table: {
  columns: string[];
  rows: Record<string, JsonCell>[];
}): boolean {
  if (!table.rows.length || !periodColumnOf(table)) return false;
  const numeric = numericColumns(table);
  if (isSummedTable(numeric)) return true;
  const hasTicket = numeric.some((c) => TICKET_NAME.test(c) && !MEASURE_NAME.test(c));
  return hasTicket && numeric.some((c) => SECONDS_COL.test(c));
}

/** Somas por dia/técnico (ex.: soma_seg_resp_media), divididas por "chamados" para obter a média. */
const SUM_COL = /^soma_/i;

/**
 * Resumo já agregado na fonte (ex.: uma linha por técnico e dia): coluna "chamados" com a
 * quantidade e colunas soma_… com a soma dos tempos. O painel soma o período e calcula a média.
 */
function isSummedTable(numeric: string[]): boolean {
  return numeric.some((c) => /^chamados$/i.test(c)) && numeric.some((c) => SUM_COL.test(c));
}

/** Nome da coluna de saída: sem soma_ e seg_ (soma_seg_resp_media → resp_media). */
function metricName(c: string): string {
  return c.replace(SUM_COL, "").replace(SECONDS_COL, "") || c;
}

/** Coluna de variação no formato da consulta original (tempo_nossa_mao → variacao_nossa_mao_pct). */
function variationName(c: string): string {
  return `variacao_${metricName(c).replace(/^tempo_/i, "")}_pct`;
}

const isSecondsCol = (c: string) => SECONDS_COL.test(c.replace(SUM_COL, ""));

function pctChange(prev: number | null, cur: number | null, zeroIsNA: boolean): string {
  const p = prev ?? 0;
  const c = cur ?? 0;
  if (p === 0) {
    if (zeroIsNA) return "N/A";
    return c > 0 ? "100.00%" : "0.00%";
  }
  if (zeroIsNA && c === 0) return "N/A";
  const v = ((c - p) / p) * 100;
  return `${v.toFixed(2)}%`;
}

/** Monta a tabela comparativa já recortada pelos filtros do painel. */
export function compareTable(
  table: { columns: string[]; rows: Record<string, JsonCell>[] },
  spec: CompareSpec,
  f: TableFilter,
): { columns: string[]; rows: Record<string, JsonCell>[]; applied: string[]; ignored: string[] } {
  const period = periodColumnOf(table);
  const numeric = numericColumns(table);
  // resumo agregado na fonte: soma "chamados" e divide as somas de tempo por ele
  const summed = isSummedTable(numeric);
  const weightCol = summed ? numeric.find((c) => /^chamados$/i.test(c))! : null;
  const countCol = summed
    ? null
    : spec.countColumn && table.columns.includes(spec.countColumn)
      ? spec.countColumn
      : (numeric.find((c) => TICKET_NAME.test(c) && !MEASURE_NAME.test(c)) ?? null);
  const groupBy = spec.groupBy?.length
    ? spec.groupBy.filter((c) => table.columns.includes(c))
    : table.columns.filter((c) => c !== period && !numeric.includes(c));
  const metrics = summed
    ? numeric.filter((c) => SUM_COL.test(c) && !groupBy.includes(c))
    : numeric.filter((c) => c !== countCol && !groupBy.includes(c));

  const cur = filterTable(table, f);
  const periodActive =
    !!(f.start || f.end) && !(f.start?.startsWith("1900") && f.end?.startsWith("2999"));
  const comparing =
    periodActive && !!f.start && !!f.end && cur.applied.some((a) => a.startsWith("período"));
  const prevRows = comparing
    ? filterTable(table, { ...f, ...previousRange(f.start!, f.end!) }).table.rows
    : [];

  type Acc = { ids: Set<string>; n: number; sums: number[]; counts: number[] };
  const groups = new Map<string, { key: Record<string, JsonCell>; cur: Acc; prev: Acc }>();
  const newAcc = (): Acc => ({
    ids: new Set(),
    n: 0,
    sums: metrics.map(() => 0),
    counts: metrics.map(() => 0),
  });
  const add = (rows: Record<string, JsonCell>[], which: "cur" | "prev") => {
    for (const r of rows) {
      const k = JSON.stringify(groupBy.map((g) => r[g] ?? ""));
      let g = groups.get(k);
      if (!g) {
        g = {
          key: Object.fromEntries(groupBy.map((c) => [c, r[c] ?? ""])),
          cur: newAcc(),
          prev: newAcc(),
        };
        groups.set(k, g);
      }
      const a = g[which];
      const w = weightCol ? (toNumber(r[weightCol]) ?? 0) : 1;
      a.n += w;
      if (countCol && r[countCol] != null && r[countCol] !== "") a.ids.add(String(r[countCol]));
      metrics.forEach((m, i) => {
        const v = toNumber(r[m]);
        if (v != null) {
          a.sums[i] += v;
          a.counts[i] += w;
        }
      });
    }
  };
  add(cur.table.rows, "cur");
  add(prevRows, "prev");

  const count = (a: Acc) => (countCol ? a.ids.size : a.n);
  const avg = (a: Acc, i: number) => (a.counts[i] ? a.sums[i] / a.counts[i] : null);
  const fmt = (m: string, v: number | null) =>
    isSecondsCol(m) ? formatDuration(v ?? 0) : v == null ? "—" : Number(v.toFixed(2));

  // mesmo formato da consulta original do PowerDash: "42x15", "-64.29%", "0d 6h 58m x 3d 19h 43m"
  const columns = [...groupBy, "chamados"];
  if (comparing) columns.push("variacao_chamados_pct");
  for (const m of metrics) {
    columns.push(metricName(m));
    if (comparing) columns.push(variationName(m));
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      groupBy
        .map((g) => String(a.key[g]).localeCompare(String(b.key[g]), "pt-BR"))
        .find((x) => x !== 0) ?? 0,
  );
  const rows = sorted
    .filter((g) => g.cur.n > 0 || (comparing && g.prev.n > 0))
    .map((g) => {
      const row: Record<string, JsonCell> = { ...g.key };
      if (comparing) {
        row.chamados = `${count(g.prev)}x${count(g.cur)}`;
        row.variacao_chamados_pct = pctChange(count(g.prev), count(g.cur), false);
      } else row.chamados = count(g.cur);
      metrics.forEach((m, i) => {
        const name = metricName(m);
        if (comparing) {
          row[name] = `${fmt(m, avg(g.prev, i))} x ${fmt(m, avg(g.cur, i))}`;
          row[variationName(m)] = pctChange(avg(g.prev, i), avg(g.cur, i), true);
        } else row[name] = fmt(m, avg(g.cur, i));
      });
      return row;
    });
  const applied = [...cur.applied];
  if (comparing) applied.push("comparado com o período anterior");
  return { columns, rows, applied, ignored: cur.ignored };
}
