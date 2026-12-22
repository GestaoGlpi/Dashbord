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
  return np != null && nc != null ? { previous: np, current: nc, duration: false } : null;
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
    if (parsed.every((p) => p != null))
      pairs.set(
        c,
        parsed.some((p) => p!.duration),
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
