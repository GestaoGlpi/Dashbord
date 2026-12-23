import { ALL, type DashboardFilters, type DateRange, type Ticket } from "./types";

/** Regra central: solução em até 24 horas. */
export const SLA_HOURS = 24;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function hoursBetween(a: string | Date, b: string | Date): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / HOUR_MS;
}

export function isSolved(t: Ticket): boolean {
  return t.status === "Solucionado" && t.solutionHours != null;
}

/**
 * Fora do SLA:
 * - com prazo do GLPI (dueAt): solução depois do prazo, ou prazo vencido na data de referência;
 * - sem prazo: regra fixa de 24 h (solucionado acima de 24 h; aberto há mais de 24 h).
 */
export function isLate(t: Ticket, referenceDate: string | Date): boolean {
  if (t.dueAt) {
    const due = new Date(t.dueAt).getTime();
    if (Number.isFinite(due)) {
      if (isSolved(t))
        return new Date(t.openedAt).getTime() + (t.solutionHours as number) * HOUR_MS > due;
      return new Date(referenceDate).getTime() > due;
    }
  }
  if (isSolved(t)) return (t.solutionHours as number) > SLA_HOURS;
  return hoursBetween(t.openedAt, referenceDate) > SLA_HOURS;
}

export function avg(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

export interface Kpis {
  total: number;
  solved: number;
  /** % dentro do SLA sobre os solucionados; null sem solucionados. */
  slaPct: number | null;
  avgSolutionHours: number | null;
  avgFirstResponseMin: number | null;
  open: number;
  late: number;
  /** % de reabertura sobre chamados com histórico conhecido; null sem histórico. */
  reopenPct: number | null;
  reopened: number;
  /** Quantidade de chamados com histórico de reabertura conhecido. */
  reopenCoverage: number;
}

export function computeKpis(tickets: Ticket[], referenceDate: string | Date): Kpis {
  const solved = tickets.filter(isSolved);
  const solvedInSla = solved.filter((t) => !isLate(t, referenceDate)).length;
  const known = tickets.filter((t) => typeof t.reopened === "boolean");
  const reopened = known.filter((t) => t.reopened === true).length;
  return {
    total: tickets.length,
    solved: solved.length,
    slaPct: solved.length ? (solvedInSla / solved.length) * 100 : null,
    avgSolutionHours: avg(solved.map((t) => t.solutionHours as number)),
    avgFirstResponseMin: avg(tickets.map((t) => t.firstResponseMin).filter(Number.isFinite)),
    open: tickets.length - solved.length,
    late: tickets.filter((t) => isLate(t, referenceDate)).length,
    reopenPct: known.length ? (reopened / known.length) * 100 : null,
    reopened,
    reopenCoverage: known.length,
  };
}

// ---------------------------------------------------------------------------
// Datas e períodos
// ---------------------------------------------------------------------------

export function monthKey(iso: string | Date): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function dayKey(iso: string | Date): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

export function daysInRange(range: DateRange): number {
  return Math.round((parseDay(range.end).getTime() - parseDay(range.start).getTime()) / DAY_MS) + 1;
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return monthKey(d);
}

const MONTHS_PT = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS_PT[m - 1]}/${String(y).slice(2)}`;
}

export function quarterKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-T${Math.floor(d.getMonth() / 3) + 1}`;
}

export function yearKey(iso: string): string {
  return String(new Date(iso).getFullYear());
}

export function availableMonths(tickets: Ticket[]): string[] {
  return Array.from(new Set(tickets.map((t) => monthKey(t.openedAt)))).sort();
}

/**
 * Meses oferecidos no seletor de período: os meses dos chamados carregados mais os últimos
 * `count` meses do calendário (até o mês atual), para que fontes JSON/SQL possam ser filtradas
 * mesmo sem chamados carregados no painel.
 */
export function pickerMonths(ticketMonths: string[], count = 24, now = new Date()): string[] {
  const out = new Set(ticketMonths);
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return Array.from(out).sort();
}

export function inRange(iso: string, range: DateRange): boolean {
  const k = dayKey(iso);
  return k >= range.start && k <= range.end;
}

/** Todos os filtros, menos o período. */
export function inScope(t: Ticket, f: Omit<DashboardFilters, "months" | "range">): boolean {
  return (
    (f.team === ALL || t.team === f.team) &&
    (f.technician === ALL || t.technician === f.technician) &&
    (f.category === ALL || t.category === f.category) &&
    (f.client === ALL || t.client === f.client) &&
    (f.priority === ALL || t.priority === f.priority) &&
    (f.type === ALL || t.type === f.type) &&
    (f.location === ALL || t.location === f.location)
  );
}

/** Aplica período e filtros gerais (equipe, técnico, categoria e cliente). */
export function filterTickets(tickets: Ticket[], f: DashboardFilters): Ticket[] {
  const months = new Set(f.months);
  return tickets.filter((t) => {
    if (f.range) {
      if (!inRange(t.openedAt, f.range)) return false;
    } else if (months.size && !months.has(monthKey(t.openedAt))) return false;
    return inScope(t, f);
  });
}

/**
 * Período anterior equivalente:
 * - meses: a mesma quantidade de meses imediatamente anteriores ao primeiro selecionado;
 * - intervalo: o mesmo número de dias imediatamente anterior.
 */
export function previousPeriodFilters(f: DashboardFilters): DashboardFilters | null {
  if (f.range) {
    const n = daysInRange(f.range);
    return { ...f, range: { start: addDays(f.range.start, -n), end: addDays(f.range.start, -1) } };
  }
  if (!f.months.length) return null;
  const sorted = [...f.months].sort();
  const n = sorted.length;
  const months = Array.from({ length: n }, (_, i) => shiftMonth(sorted[0], -(n - i)));
  return { ...f, months };
}

export function describePeriod(f: DashboardFilters): string {
  if (f.range) return `${formatDay(f.range.start)} a ${formatDay(f.range.end)}`;
  if (!f.months.length) return "Todo o período";
  const s = [...f.months].sort();
  if (s.length === 1) return formatMonth(s[0]);
  return `${formatMonth(s[0])} a ${formatMonth(s[s.length - 1])} (${s.length} meses)`;
}

export function formatDay(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}/${m}/${y}`;
}

// ---------------------------------------------------------------------------
// Distribuições e análises auxiliares
// ---------------------------------------------------------------------------

export function countBy<K extends string>(tickets: Ticket[], key: (t: Ticket) => K) {
  const map = new Map<K, number>();
  for (const t of tickets) map.set(key(t), (map.get(key(t)) ?? 0) + 1);
  return Array.from(map, ([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

export type CategoryClass = "Crítico" | "Estável" | "Eficiente";

/** >30% fora do SLA = Crítico; >15% até 30% = Estável; até 15% = Eficiente. */
export function classifyLatePct(pct: number): CategoryClass {
  if (pct > 30) return "Crítico";
  if (pct > 15) return "Estável";
  return "Eficiente";
}

export interface GroupStats {
  name: string;
  total: number;
  late: number;
  latePct: number;
  slaPct: number | null;
  avgSolutionHours: number | null;
  classification: CategoryClass;
}

export function statsBy(
  tickets: Ticket[],
  key: (t: Ticket) => string,
  referenceDate: string | Date,
): GroupStats[] {
  const groups = new Map<string, Ticket[]>();
  for (const t of tickets) {
    const k = key(t);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  return Array.from(groups, ([name, list]) => {
    const k = computeKpis(list, referenceDate);
    const latePct = list.length ? (k.late / list.length) * 100 : 0;
    return {
      name,
      total: list.length,
      late: k.late,
      latePct,
      slaPct: k.slaPct,
      avgSolutionHours: k.avgSolutionHours,
      classification: classifyLatePct(latePct),
    };
  }).sort((a, b) => b.total - a.total);
}

export function criticalCategories(tickets: Ticket[], referenceDate: string | Date): string[] {
  return statsBy(tickets, (t) => t.category, referenceDate)
    .filter((s) => s.classification === "Crítico")
    .map((s) => s.name);
}

export function monthlyEvolution(tickets: Ticket[], referenceDate: string | Date) {
  const months = availableMonths(tickets);
  return months.map((m) => {
    const list = tickets.filter((t) => monthKey(t.openedAt) === m);
    const k = computeKpis(list, referenceDate);
    return { month: m, label: formatMonth(m), total: k.total, slaPct: k.slaPct, late: k.late };
  });
}

export function lateTickets(tickets: Ticket[], referenceDate: string | Date): Ticket[] {
  return tickets.filter((t) => isLate(t, referenceDate));
}

export const AGING_BUCKETS = [
  { label: "Até 1 dia", max: 24 },
  { label: "1 a 3 dias", max: 72 },
  { label: "3 a 7 dias", max: 168 },
  { label: "7 a 30 dias", max: 720 },
  { label: "Mais de 30 dias", max: Infinity },
];

export function agingOfOpen(tickets: Ticket[], referenceDate: string | Date) {
  const open = tickets.filter((t) => !isSolved(t));
  return AGING_BUCKETS.map((b, i) => {
    const min = i === 0 ? -Infinity : AGING_BUCKETS[i - 1].max;
    const value = open.filter((t) => {
      const h = hoursBetween(t.openedAt, referenceDate);
      return h > min && h <= b.max;
    }).length;
    return { name: b.label, value };
  });
}

export function insights(tickets: Ticket[], referenceDate: string | Date): string[] {
  const out: string[] = [];
  if (!tickets.length) return out;
  const k = computeKpis(tickets, referenceDate);
  const cats = statsBy(tickets, (t) => t.category, referenceDate);
  const crit = cats.filter((c) => c.classification === "Crítico");
  if (crit.length)
    out.push(`${crit.length} categoria(s) crítica(s): ${crit.map((c) => c.name).join(", ")}.`);
  const teams = statsBy(tickets, (t) => t.team, referenceDate);
  if (teams[0]) out.push(`Maior volume: equipe ${teams[0].name} (${teams[0].total} chamados).`);
  if (k.slaPct != null)
    out.push(`${k.slaPct.toFixed(1)}% dos solucionados dentro do SLA de ${SLA_HOURS} h.`);
  if (k.open) out.push(`${k.open} chamado(s) em aberto.`);
  return out;
}

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

export function fmtNumber(v: number | null | undefined, digits = 0): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  return v == null ? "—" : `${fmtNumber(v, digits)}%`;
}

export function fmtHours(v: number | null | undefined): string {
  return v == null ? "—" : `${fmtNumber(v, 1)} h`;
}

export function fmtMinutes(v: number | null | undefined): string {
  return v == null ? "—" : `${fmtNumber(v, 0)} min`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
