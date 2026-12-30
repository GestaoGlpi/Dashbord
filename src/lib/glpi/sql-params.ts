import { dayKey, parseDay, shiftMonth } from "./metrics";
import { ALL, type DashboardFilters } from "./types";

/**
 * Variáveis de filtro do painel disponíveis em consultas SQL e URLs JSON:
 *   {inicio}  início do período   ('AAAA-MM-DD 00:00:00')
 *   {fim}     fim do período      ('AAAA-MM-DD 23:59:59')
 *   {equipe}  equipe selecionada  (NULL quando "todas")
 *   {tecnico}, {categoria}, {cliente}, {prioridade}, {tipo}, {localizacao} seleção correspondente (NULL quando "todos")
 * Na SQL, use SEM aspas: WHERE t.date BETWEEN {inicio} AND {fim}
 *                        AND ({equipe} IS NULL OR g.name = {equipe})
 */
export const PARAM_NAMES = [
  "inicio",
  "fim",
  "equipe",
  "tecnico",
  "categoria",
  "cliente",
  "prioridade",
  "tipo",
  "localizacao",
] as const;
export type ParamName = (typeof PARAM_NAMES)[number];
export type DashboardParams = Record<ParamName, string | null> & {
  /**
   * Meses escolhidos (AAAA-MM), só quando não são seguidos (ex.: setembro e novembro). Vale para
   * as visões da Central de consultas; {inicio} e {fim} continuam indo do primeiro ao último.
   */
  meses?: string[];
};

export function paramsFromFilters(f: DashboardFilters, availableMonths: string[]): DashboardParams {
  let start = "1900-01-01";
  let end = "2999-12-31";
  let split: string[] | null = null;
  if (f.range) {
    start = f.range.start;
    end = f.range.end;
  } else {
    const months = (f.months.length ? f.months : availableMonths).slice().sort();
    if (months.length) {
      start = `${months[0]}-01`;
      const [y, m] = months[months.length - 1].split("-").map(Number);
      end = dayKey(new Date(y, m, 0));
    }
    const chosen = Array.from(new Set(f.months)).sort();
    if (chosen.some((m, i) => i > 0 && m !== shiftMonth(chosen[i - 1], 1))) split = chosen;
  }
  return {
    inicio: `${start} 00:00:00`,
    fim: `${end} 23:59:59`,
    equipe: f.team === ALL ? null : f.team,
    tecnico: f.technician === ALL ? null : f.technician,
    categoria: f.category === ALL ? null : f.category,
    cliente: f.client === ALL ? null : f.client,
    prioridade: f.priority === ALL ? null : f.priority,
    tipo: f.type === ALL ? null : f.type,
    localizacao: f.location === ALL ? null : f.location,
    ...(split && { meses: split }),
  };
}

/** Lista as variáveis usadas no texto (fora de literais de string). */
export function usedParams(sql: string): ParamName[] {
  const found = new Set<ParamName>();
  scan(sql, (name) => found.add(name));
  return Array.from(found);
}

function scan(sql: string, onParam: (name: ParamName, start: number, end: number) => void) {
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      quote = c;
      continue;
    }
    if (c === "{") {
      const m =
        /^\{(inicio|fim|equipe|tecnico|categoria|cliente|prioridade|tipo|localizacao)\}/.exec(
          sql.slice(i),
        );
      if (m) {
        onParam(m[1] as ParamName, i, i + m[0].length);
        i += m[0].length - 1;
      }
    }
  }
}

/** Troca {variavel} por ? (parâmetro do driver) e devolve os valores na ordem. */
export function bindParams(
  sql: string,
  params: Partial<DashboardParams>,
): { sql: string; values: (string | null)[] } {
  const parts: string[] = [];
  const values: (string | null)[] = [];
  let last = 0;
  scan(sql, (name, start, end) => {
    parts.push(sql.slice(last, start), "?");
    values.push(params[name] ?? null);
    last = end;
  });
  parts.push(sql.slice(last));
  return { sql: parts.join(""), values };
}

/** Variáveis na URL (valores codificados; datas sem horário; vazio quando "todos"). */
export function bindUrlParams(url: string, params: Partial<DashboardParams>): string {
  return url.replace(
    /\{(inicio|fim|equipe|tecnico|categoria|cliente|prioridade|tipo|localizacao)\}/g,
    (_, name: ParamName) => {
      const v = params[name];
      if (v == null) return "";
      return encodeURIComponent(name === "inicio" || name === "fim" ? v.slice(0, 10) : v);
    },
  );
}

/** Período do painel em dias (para textos de ajuda). */
export function describeParams(p: DashboardParams): string {
  const s = p.inicio?.slice(0, 10) ?? "";
  const e = p.fim?.slice(0, 10) ?? "";
  const days =
    s && e && s > "1900" && e < "2999"
      ? Math.round((parseDay(e).getTime() - parseDay(s).getTime()) / 86_400_000) + 1
      : null;
  return days ? `${s} a ${e} (${days} dias)` : "todo o período";
}
