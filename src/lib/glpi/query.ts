import { dayKey, isLate, isSolved, monthKey } from "./metrics";
import type { Ticket } from "./types";

/**
 * Linguagem de filtro própria (NÃO é SQL).
 *
 *   status:aberto sla:fora
 *   solucao:>48
 *   resposta:>60
 *   equipe:Sistemas OR equipe:Inovação
 *   cliente:"Hotel Sol" -categoria:Rede
 *
 * Termos são combinados por AND; OR/OU cria alternativas; "-" exclui; aspas agrupam.
 */

export type QueryField =
  | "status"
  | "sla"
  | "cliente"
  | "categoria"
  | "equipe"
  | "tecnico"
  | "solucao"
  | "resposta"
  | "data"
  | "mes"
  | "id"
  | "requerente"
  | "prioridade"
  | "tipo"
  | "localizacao"
  | "text";

const FIELD_ALIASES: Record<string, QueryField> = {
  status: "status",
  situacao: "status",
  sla: "sla",
  cliente: "cliente",
  client: "cliente",
  entidade: "cliente",
  categoria: "categoria",
  category: "categoria",
  cat: "categoria",
  equipe: "equipe",
  team: "equipe",
  grupo: "equipe",
  tecnico: "tecnico",
  técnico: "tecnico",
  tech: "tecnico",
  solucao: "solucao",
  solução: "solucao",
  solution: "solucao",
  resposta: "resposta",
  response: "resposta",
  data: "data",
  date: "data",
  aberto_em: "data",
  mes: "mes",
  mês: "mes",
  month: "mes",
  id: "id",
  numero: "id",
  requerente: "requerente",
  prioridade: "prioridade",
  tipo: "tipo",
  localizacao: "localizacao",
  localização: "localizacao",
  local: "localizacao",
  solicitante: "requerente",
};

type Op = ":" | ">" | "<" | ">=" | "<=" | "=";

export interface Term {
  field: QueryField;
  op: Op;
  value: string;
  negate: boolean;
}

/** Disjunção de conjunções: [[a AND b] OR [c]] */
export type ParsedQuery = Term[][];

export class QueryError extends Error {}

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let cur = "";
  let quoted = false;
  for (const c of input) {
    if (c === '"') {
      quoted = !quoted;
      cur += c;
    } else if (/\s/.test(c) && !quoted) {
      if (cur) tokens.push(cur);
      cur = "";
    } else cur += c;
  }
  if (quoted) throw new QueryError("Aspas não fechadas.");
  if (cur) tokens.push(cur);
  return tokens;
}

const unquote = (s: string) =>
  s.startsWith('"') && s.endsWith('"') && s.length >= 2 ? s.slice(1, -1) : s;

function parseTerm(token: string): Term {
  let negate = false;
  let t = token;
  if (t.startsWith("-") && t.length > 1) {
    negate = true;
    t = t.slice(1);
  }
  const m = t.match(/^([a-zA-ZÀ-ú_]+):(>=|<=|>|<|=)?(.*)$/);
  if (m && FIELD_ALIASES[m[1].toLowerCase()]) {
    const value = unquote(m[3]);
    if (value === "") throw new QueryError(`Valor ausente para "${m[1]}".`);
    return { field: FIELD_ALIASES[m[1].toLowerCase()], op: (m[2] as Op) ?? ":", value, negate };
  }
  if (m && !t.startsWith('"')) throw new QueryError(`Campo desconhecido: "${m[1]}".`);
  return { field: "text", op: ":", value: unquote(t), negate };
}

export function parseQuery(input: string): ParsedQuery {
  const groups: ParsedQuery = [[]];
  for (const tok of tokenize(input.trim())) {
    if (/^(or|ou|\|\|)$/i.test(tok)) {
      if (!groups[groups.length - 1].length) throw new QueryError("OR sem termo anterior.");
      groups.push([]);
      continue;
    }
    if (/^(and|e|&&)$/i.test(tok)) continue;
    groups[groups.length - 1].push(parseTerm(tok));
  }
  if (groups.length > 1 && !groups[groups.length - 1].length)
    throw new QueryError("OR sem termo seguinte.");
  return groups.filter((g) => g.length);
}

const norm = (s: string | null | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const HAYSTACKS = new WeakMap<Ticket, string>();
/** Tudo o que a busca por texto olha em um chamado, já sem acentos. */
function haystack(t: Ticket): string {
  let h = HAYSTACKS.get(t);
  if (h == null) {
    h = norm([t.id, t.title, t.client, t.category, t.technician, t.team, t.requester].join(" "));
    HAYSTACKS.set(t, h);
  }
  return h;
}
/** "#39168" vale o mesmo que "39168". */
const plainNumber = (s: string) => s.replace(/^#(?=\d+$)/, "");

/** Número do chamado, quando o texto é só isso ("39168" ou "#39168"). */
export function ticketNumber(text: string): number | null {
  const m = text.trim().match(/^#?\s*(\d+)$/);
  return m ? Number(m[1]) : null;
}

/** Busca simples: todas as palavras, em qualquer ordem, com ou sem acento. */
export function textMatcher(text: string): (t: Ticket) => boolean {
  const words = norm(text.trim().replace(/^#\s+(?=\d+$)/, "#"))
    .split(/\s+/)
    .filter(Boolean)
    .map(plainNumber);
  return (t) => {
    const hay = haystack(t);
    return words.every((w) => hay.includes(w));
  };
}

function compareNum(actual: number | null, op: Op, raw: string): boolean {
  if (actual == null) return false;
  const v = Number(raw.replace(",", "."));
  if (!Number.isFinite(v)) throw new QueryError(`Número inválido: "${raw}".`);
  switch (op) {
    case ">":
      return actual > v;
    case "<":
      return actual < v;
    case ">=":
      return actual >= v;
    case "<=":
      return actual <= v;
    default:
      return actual === v;
  }
}

function normalizeDateValue(raw: string): string {
  const br = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const brm = raw.match(/^(\d{2})\/(\d{4})$/);
  if (brm) return `${brm[2]}-${brm[1]}`;
  return raw;
}

function compareStr(actual: string, op: Op, v: string): boolean {
  switch (op) {
    case ">":
      return actual > v;
    case "<":
      return actual < v;
    case ">=":
      return actual >= v;
    case "<=":
      return actual <= v;
    default:
      return actual.startsWith(v);
  }
}

function matchTerm(t: Ticket, term: Term, ref: string): boolean {
  const v = norm(term.value);
  switch (term.field) {
    case "status": {
      const solved = isSolved(t);
      if (/^(aberto|open|em aberto|pendente)/.test(v)) return !solved;
      if (/^(solucionado|resolvido|fechado|solved|closed)/.test(v)) return solved;
      throw new QueryError(`Status inválido: "${term.value}" (use aberto ou solucionado).`);
    }
    case "sla": {
      const late = isLate(t, ref);
      if (/^(fora|atrasado|late|out)/.test(v)) return late;
      if (/^(dentro|ok|in|no prazo)/.test(v)) return !late;
      throw new QueryError(`SLA inválido: "${term.value}" (use dentro ou fora).`);
    }
    case "cliente":
      return norm(t.client).includes(v);
    case "categoria":
      return norm(t.category).includes(v);
    case "equipe":
      return norm(t.team).includes(v);
    case "tecnico":
      return norm(t.technician).includes(v);
    case "requerente":
      return norm(t.requester).includes(v);
    case "prioridade":
      return norm(t.priority) === v;
    case "tipo":
      return norm(t.type).startsWith(v);
    case "localizacao":
      return norm(t.location).includes(v);
    case "solucao":
      return compareNum(t.solutionHours, term.op, term.value);
    case "resposta":
      return compareNum(t.firstResponseMin, term.op, term.value);
    case "id":
      return compareNum(t.id, term.op, plainNumber(term.value));
    case "data":
      return compareStr(dayKey(t.openedAt), term.op, normalizeDateValue(term.value));
    case "mes":
      return compareStr(monthKey(t.openedAt), term.op, normalizeDateValue(term.value));
    case "text":
      return haystack(t).includes(plainNumber(v));
  }
}

export function compileQuery(input: string, referenceDate: string): (t: Ticket) => boolean {
  const parsed = parseQuery(input);
  if (!parsed.length) return () => true;
  return (t) =>
    parsed.some((group) =>
      group.every((term) => matchTerm(t, term, referenceDate) !== term.negate),
    );
}

/** Aplica a query; lança QueryError com mensagem amigável quando inválida. */
export function applyQuery(tickets: Ticket[], input: string, referenceDate: string): Ticket[] {
  if (!input.trim()) return tickets;
  const pred = compileQuery(input, referenceDate);
  return tickets.filter(pred);
}

export function looksLikeSql(input: string): boolean {
  return /^\s*(select|with)\b/i.test(input);
}

export const QUERY_EXAMPLES = [
  "status:aberto sla:fora",
  "solucao:>48",
  "resposta:>60",
  "equipe:Sistemas OR equipe:Inovação",
  'cliente:"Hotel Sol" -categoria:Rede',
];
