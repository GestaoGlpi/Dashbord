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
export function normalizeJsonPayload(payload: unknown): JsonTable {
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
  const rows = list.slice(0, JSON_MAX_ROWS).map((item) => {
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
    if (!TICKET_NAME.test(c)) return false;
    if (MEASURE_NAME.test(c) && !/^tickets?_|ids?$/i.test(c)) return false;
    const values = table.rows.map((r) => r[c]).filter((v) => v != null && v !== "");
    const withIds = values.filter((v) => parseTicketIds(v).length > 0);
    // números inteiros simples só contam se o nome for explícito (ex.: "id", "ticket_id")
    const hasList = withIds.some((v) => typeof v === "string");
    return withIds.length > 0 && (hasList || /ticket|chamado|^id$|_id$/i.test(c));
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
}

/** Colunas numéricas (em ordem) de uma tabela. */
export function numericColumns(t: JsonTable): string[] {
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
