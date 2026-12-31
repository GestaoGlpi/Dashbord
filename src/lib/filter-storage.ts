import { companyName } from "./glpi/companies";
import { ALL, EMPTY_FILTERS, type DashboardFilters, type Ticket } from "./glpi/types";

/**
 * Filtros guardados neste navegador, por usuário. Atalhos ("3 meses") são guardados como
 * atalho, para que no mês seguinte continuem significando os últimos 3 meses.
 */
const LAST = [1, 3, 6, 12] as const;

type StoredPeriod =
  | { kind: "all" }
  | { kind: "last"; n: number }
  | { kind: "months"; months: string[] }
  | { kind: "range"; start: string; end: string };

interface Stored {
  v: 1;
  period: StoredPeriod;
  team: string;
  technician: string;
  category: string;
  client: string;
  priority?: string;
  type?: string;
  location?: string;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Atalho "últimos N meses" que corresponde aos meses (em ordem crescente), se houver. */
const lastOf = (months: string[], calendar: string[]) =>
  months.length ? LAST.find((n) => same(months, calendar.slice(-n))) : undefined;

/**
 * Virada do mês com a tela aberta: "últimos N meses" do calendário anterior passa a ser
 * "últimos N meses" do novo. Meses avulsos e intervalos de dias ficam como estão
 * (devolve o mesmo objeto quando nada muda).
 */
export function followCalendar(
  f: DashboardFilters,
  previous: string[],
  calendar: string[],
): DashboardFilters {
  if (f.range || !calendar.length) return f;
  const current = [...f.months].sort();
  const last = lastOf(current, previous);
  if (!last) return f;
  const months = calendar.slice(-last);
  return same(current, months) ? f : { ...f, months };
}

/** @param calendar meses oferecidos no seletor, em ordem crescente */
export function encodeFilters(f: DashboardFilters, calendar: string[]): string {
  const months = [...f.months].sort();
  const last = lastOf(months, calendar);
  const period: StoredPeriod = f.range
    ? { kind: "range", ...f.range }
    : !months.length
      ? { kind: "all" }
      : last
        ? { kind: "last", n: last }
        : { kind: "months", months };
  const { team, technician, category, client, priority, type, location } = f;
  return JSON.stringify({
    v: 1,
    period,
    team,
    technician,
    category,
    client,
    priority,
    type,
    location,
  } satisfies Stored);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;

/** null quando não há nada guardado ou o conteúdo não é reconhecido. */
export function decodeFilters(raw: string | null, calendar: string[]): DashboardFilters | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<Stored>;
    if (s?.v !== 1 || !s.period) return null;
    const str = (v: unknown) => (typeof v === "string" && v ? v : ALL);
    const out: DashboardFilters = {
      ...EMPTY_FILTERS,
      team: str(s.team),
      technician: str(s.technician),
      category: str(s.category),
      client: str(s.client),
      priority: str(s.priority),
      type: str(s.type),
      location: str(s.location),
    };
    const p = s.period;
    if (p.kind === "range") {
      if (!DAY.test(p.start) || !DAY.test(p.end) || p.start > p.end) return null;
      out.range = { start: p.start, end: p.end };
    } else if (p.kind === "last") out.months = calendar.slice(-p.n);
    else if (p.kind === "months") {
      out.months = p.months.filter((m) => MONTH.test(m));
      if (!out.months.length) return null;
    } else if (p.kind !== "all") return null;
    return out;
  } catch {
    return null;
  }
}

/**
 * Escolhas guardadas com o nome antigo: a categoria era só a última parte do caminho e o cliente,
 * o final do e-mail. Sem isso, o painel abriria vazio. Devolve o mesmo objeto quando nada muda.
 */
export function renameFilters(f: DashboardFilters, tickets: Ticket[]): DashboardFilters {
  let { category, client } = f;
  if (category !== ALL) {
    const all = new Set(tickets.map((t) => t.category));
    const found = all.has(category) ? [] : [...all].filter((c) => c.endsWith(` > ${category}`));
    // o nome antigo valia para mais de uma: não há como saber qual
    if (found.length) category = found.length === 1 ? found[0] : ALL;
  }
  if (client !== ALL) {
    const name = companyName(client);
    if (name !== client && !tickets.some((t) => t.client === client))
      if (tickets.some((t) => t.client === name)) client = name;
  }
  return category === f.category && client === f.client ? f : { ...f, category, client };
}

export const filtersKey = (userId: string) => `pontestur.filters:${userId}`;

export function loadFilters(userId: string, calendar: string[]): DashboardFilters | null {
  if (typeof localStorage === "undefined") return null;
  return decodeFilters(localStorage.getItem(filtersKey(userId)), calendar);
}

export function saveFilters(userId: string, f: DashboardFilters, calendar: string[]) {
  localStorage.setItem(filtersKey(userId), encodeFilters(f, calendar));
}
