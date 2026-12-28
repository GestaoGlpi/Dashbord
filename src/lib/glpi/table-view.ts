import { parsePeriodCell, toNumber, type JsonCell } from "./json-source";

/**
 * Leitura das tabelas de fontes JSON/SQL: junta "anterior x atual" e a variação em uma única
 * coluna e permite ordenar por qualquer coluna. Funções puras, sem depender da tela.
 */

const DURATION = /^(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/i;

/** "1d 2h 30m" em segundos; null quando não é uma duração. */
export function parseDuration(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = v.trim().match(DURATION);
  if (!m || (m[1] == null && m[2] == null && m[3] == null)) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60;
}

/** Duração curta: "1d 16h", "2h 40m", "35m". */
export function shortDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export interface Pair {
  previous: number;
  current: number;
  /** Os valores são durações (em segundos). */
  duration: boolean;
  /** Os valores são percentuais. */
  percent?: boolean;
}

/** "42x15" ou "0d 2h 0m x 0d 3h 5m" → anterior e atual. */
export function parsePair(v: unknown): Pair | null {
  if (typeof v !== "string") return null;
  const parts = v.split(/\s*[x×]\s*/i);
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) return null;
  const [p, c] = parts;
  const dp = parseDuration(p);
  const dc = parseDuration(c);
  if (dp != null && dc != null) return { previous: dp, current: dc, duration: true };
  const np = toNumber(p);
  const nc = toNumber(c);
  if (np == null || nc == null) return null;
  const percent = p.trim().endsWith("%") && c.trim().endsWith("%");
  return { previous: np, current: nc, duration: false, ...(percent && { percent }) };
}

export type ColumnView =
  | { kind: "plain"; column: string }
  | {
      kind: "pair";
      column: string;
      /** Coluna de variação incorporada (não aparece separada). */
      variation: string | null;
      duration: boolean;
    };

type Row = Record<string, JsonCell | boolean>;

const base = (c: string) =>
  c
    .toLowerCase()
    .replace(/^varia[cç][aã]o_/, "")
    .replace(/_?(pct|percentual)$/, "");
const isVariation = (c: string) => /^varia[cç][aã]o_/i.test(c);

/** Define como cada coluna aparece; colunas "anterior x atual" absorvem a sua variação. */
export function planColumns(columns: string[], rows: Row[]): ColumnView[] {
  const pairs = new Map<string, boolean>();
  for (const c of columns) {
    const values = rows.map((r) => r[c]).filter((v) => v != null && v !== "");
    if (!values.length) continue;
    const parsed = values.map(parsePair);
    // linhas sem período anterior trazem só o valor atual
    const single = (v: unknown) => toNumber(v) != null || parseDuration(v) != null;
    if (parsed.some((p) => p != null) && parsed.every((p, i) => p != null || single(values[i])))
      pairs.set(
        c,
        parsed.some((p) => p?.duration),
      );
  }
  const used = new Set<string>();
  const variationOf = (c: string) => {
    const names = [c.toLowerCase(), c.toLowerCase().replace(/^tempo_/, "")];
    const v = columns.find((x) => isVariation(x) && names.includes(base(x)));
    if (v) used.add(v);
    return v ?? null;
  };
  const views = columns.map<ColumnView>((c) =>
    pairs.has(c)
      ? { kind: "pair", column: c, variation: variationOf(c), duration: pairs.get(c)! }
      : { kind: "plain", column: c },
  );
  return views.filter((v) => v.kind === "pair" || !used.has(v.column));
}

/** Variação informada pela fonte; sem ela, calculada. null quando não há base de comparação. */
export function pairVariation(pair: Pair, given: unknown): number | null {
  const n = given == null || given === "" ? null : toNumber(given);
  if (n != null) return n;
  if (typeof given === "string" && /n\/?a/i.test(given)) return null;
  return pair.previous ? ((pair.current - pair.previous) / pair.previous) * 100 : null;
}

const LOWER_IS_BETTER = /reabert|fora|atras|transfer|escalon|pendente/i;
const HIGHER_IS_BETTER = /sla|contato|cumpri|solucionad/i;

/** A mudança é boa? Tempos: menos é melhor; percentuais dependem do assunto; quantidade é neutra. */
export function pairTone(pair: Pair, column: string): "good" | "bad" | "neutral" {
  const diff = pair.current - pair.previous;
  if (!diff) return "neutral";
  if (pair.duration) return diff < 0 ? "good" : "bad";
  if (!pair.percent) return "neutral";
  if (LOWER_IS_BETTER.test(column)) return diff < 0 ? "good" : "bad";
  if (HIGHER_IS_BETTER.test(column)) return diff > 0 ? "good" : "bad";
  return "neutral";
}

export type SortDir = "asc" | "desc";
export interface SortState {
  column: string;
  dir: SortDir;
}

/** Clique no cabeçalho: do maior para o menor, depois do menor para o maior, depois a ordem original. */
export function nextSort(cur: SortState | null, column: string, first: SortDir): SortState | null {
  if (cur?.column !== column) return { column, dir: first };
  return cur.dir === first ? { column, dir: first === "desc" ? "asc" : "desc" } : null;
}

/** Valor comparável de uma célula (pares ordenam pelo valor atual). */
export function sortValue(v: unknown): number | string | null {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = toNumber(v);
  if (n != null) return n;
  const d = parseDuration(v) ?? parsePair(v)?.current;
  if (d != null) return d;
  const p = parsePeriodCell(v);
  if (p) return p.start;
  return String(v);
}

/** Ordena sem alterar a lista; vazios ficam sempre no fim. */
export function sortRows<T>(rows: T[], get: (row: T) => unknown, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: sortValue(get(row)) }))
    .sort((a, b) => {
      if (a.v == null || b.v == null) return a.v == null ? (b.v == null ? a.i - b.i : 1) : -1;
      const c =
        typeof a.v === "number" && typeof b.v === "number"
          ? a.v - b.v
          : String(a.v).localeCompare(String(b.v), "pt-BR", { numeric: true, sensitivity: "base" });
      return c * sign || a.i - b.i;
    })
    .map((x) => x.row);
}

// ---------------------------------------------------------------------------
// Leitura visual: grupos, barras e quantas linhas cabem
// ---------------------------------------------------------------------------

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Colunas que só repetem o grupo da primeira coluna: ela mesma e os totais dela
 * (ex.: "cliente" e "total_do_cliente"). Vazio quando a primeira coluna não agrupa linhas.
 */
export function groupColumns(views: ColumnView[], rows: Row[]): Set<string> {
  const first = views[0]?.column;
  const out = new Set<string>();
  if (!first || rows.length < 3) return out;
  const text = (r: Row) => (typeof r[first] === "string" ? (r[first] as string).trim() : "");
  // só texto agrupa: números iguais em sequência são coincidência
  if (rows.some((r) => text(r) && sortValue(r[first]) !== r[first])) return out;
  if (!rows.some((r, i) => i > 0 && text(r) && text(r) === text(rows[i - 1]))) return out;
  out.add(first);
  for (const { column } of views.slice(1)) {
    if (!plain(column).split("_").includes(plain(first))) continue;
    const seen = new Map<string, unknown>();
    if (
      rows.every((r) => {
        const key = text(r);
        if (!seen.has(key)) seen.set(key, r[column]);
        return seen.get(key) === r[column];
      })
    )
      out.add(column);
  }
  return out;
}

/** A linha continua o grupo da linha de cima? */
export const continuesGroup = (views: ColumnView[], rows: Row[], i: number): boolean => {
  const first = views[0]?.column;
  return i > 0 && !!rows[i][first] && rows[i][first] === rows[i - 1][first];
};

const RANK = /^(posicao|ranking|rank|pos|#)$/;
export const isRankColumn = (c: string) => RANK.test(plain(c).trim());

/** Valor de uma célula para o tamanho da barra (pares usam o atual). */
export const barValue = (v: unknown): number | null =>
  parsePair(v)?.current ?? (v == null || v === "" ? null : toNumber(v));

const isPercent = (v: unknown) => typeof v === "string" && v.trim().endsWith("%");

/**
 * Colunas que ganham barra e o valor que enche a barra: a primeira quantidade da tabela
 * (cheia no maior valor) e as taxas de 0 a 100%. Mais do que isso voltaria a ser ruído.
 */
export function barColumns(
  views: ColumnView[],
  rows: Row[],
  skip: Iterable<string> = [],
): Map<string, number> {
  const out = new Map<string, number>();
  const ignore = new Set(skip);
  let counted = false;
  if (rows.length < 2) return out;
  for (const v of views) {
    if (ignore.has(v.column) || isRankColumn(v.column)) continue;
    if (v.kind === "pair" && v.duration) continue;
    const cells = rows.map((r) => r[v.column]).filter((x) => x != null && x !== "");
    const values = cells.map(barValue);
    if (!values.length || values.some((n) => n == null || n < 0)) continue;
    const max = Math.max(...(values as number[]));
    if (cells.some(isPercent)) {
      // taxas pequenas (ex.: 3% de reabertura) virariam barras vazias
      if (max >= 40 && max <= 100) out.set(v.column, 100);
    } else if (!counted && max > 0) {
      counted = true;
      out.set(v.column, max);
    }
  }
  return out;
}

const ROW_HEIGHT = 54;

/** Linhas mostradas antes de "Mostrar todas": tabelas curtas aparecem inteiras, sem linha cortada. */
export function visibleRows(total: number, height: number): number {
  const fit = Math.max(8, Math.floor((height - 48) / ROW_HEIGHT));
  // esconder duas ou três linhas atrás de um botão atrapalha mais do que ajuda
  return total <= Math.max(10, fit + 3) ? total : fit;
}

/** Iniciais para o avatar: "Ana de Souza" → "AS". */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
}
