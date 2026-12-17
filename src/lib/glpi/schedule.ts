import { computeKpis, criticalCategories, fmtHours, fmtPct, isLate } from "./metrics";
import type { Ticket } from "./types";

export type Frequency = "daily" | "weekly" | "monthly";

export interface ReportSchedule {
  id: string;
  name: string;
  active: boolean;
  frequency: Frequency;
  /** Horário de Brasília (UTC-3), "HH:MM". */
  time: string;
  /** 0 = domingo … 6 = sábado (frequência semanal). */
  weekday: number;
  /** 1–31 (frequência mensal); ajustado ao último dia em meses mais curtos. */
  monthDay: number;
  recipients: string[];
  webhookUrl: string;
}

export interface ReportRun {
  id: string;
  scheduleId: string;
  scheduleName: string;
  occurrence: string;
  createdAt: string;
  recipients: string[];
  status: "success" | "partial" | "error" | "skipped";
  message: string;
}

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  daily: "Diária",
  weekly: "Semanal",
  monthly: "Mensal",
};

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Brasília: deslocamento fixo UTC-3. */
export const BRT_OFFSET_HOURS = -3;

function daysInMonthUtc(year: number, month0: number) {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/** Converte data/hora de Brasília em instante UTC. */
function brtToUtc(year: number, month0: number, day: number, hh: number, mm: number): Date {
  return new Date(Date.UTC(year, month0, day, hh - BRT_OFFSET_HOURS, mm));
}

/** Última ocorrência prevista (<= now) do agendamento. */
export function lastOccurrence(s: ReportSchedule, now: Date = new Date()): Date {
  const [hh, mm] = s.time.split(":").map(Number);
  // "agora" em horário de Brasília, representado em campos UTC
  const brtNow = new Date(now.getTime() + BRT_OFFSET_HOURS * 3_600_000);
  const y = brtNow.getUTCFullYear();
  const m = brtNow.getUTCMonth();
  const d = brtNow.getUTCDate();

  if (s.frequency === "daily") {
    let occ = brtToUtc(y, m, d, hh, mm);
    if (occ > now) occ = brtToUtc(y, m, d - 1, hh, mm);
    return occ;
  }
  if (s.frequency === "weekly") {
    const dow = brtNow.getUTCDay();
    let back = (dow - s.weekday + 7) % 7;
    let occ = brtToUtc(y, m, d - back, hh, mm);
    if (occ > now) {
      back += 7;
      occ = brtToUtc(y, m, d - back, hh, mm);
    }
    return occ;
  }
  const dayThis = Math.min(s.monthDay, daysInMonthUtc(y, m));
  let occ = brtToUtc(y, m, dayThis, hh, mm);
  if (occ > now) {
    const py = m === 0 ? y - 1 : y;
    const pm = m === 0 ? 11 : m - 1;
    occ = brtToUtc(py, pm, Math.min(s.monthDay, daysInMonthUtc(py, pm)), hh, mm);
  }
  return occ;
}

/**
 * Deve executar? A última ocorrência prevista ocorreu na última hora e ainda
 * não foi registrada para este agendamento.
 */
export function isDue(
  s: ReportSchedule,
  runs: Pick<ReportRun, "scheduleId" | "occurrence">[],
  now: Date = new Date(),
): Date | null {
  if (!s.active) return null;
  const occ = lastOccurrence(s, now);
  if (now.getTime() - occ.getTime() > 3_600_000) return null;
  const iso = occ.toISOString();
  if (runs.some((r) => r.scheduleId === s.id && r.occurrence === iso)) return null;
  return occ;
}

export interface ScheduledSummary {
  periodDays: number;
  total: number;
  /** Atenção: chamados não atrasados sobre TODOS os chamados do período (difere do KPI principal). */
  withinSlaPct: number | null;
  avgSolutionHours: number | null;
  criticalCategories: string[];
  text: string;
}

/** Resumo dos últimos 30 dias da lista compartilhada. */
export function buildScheduledSummary(
  tickets: Ticket[],
  now: Date = new Date(),
  title = "Relatório PontesTur",
): ScheduledSummary {
  const from = now.getTime() - 30 * 86_400_000;
  const list = tickets.filter((t) => {
    const ts = new Date(t.openedAt).getTime();
    return ts >= from && ts <= now.getTime();
  });
  const ref = now.toISOString();
  const k = computeKpis(list, ref);
  const notLate = list.filter((t) => !isLate(t, ref)).length;
  const withinSlaPct = list.length ? (notLate / list.length) * 100 : null;
  const crit = criticalCategories(list, ref);
  const text = [
    `*${title}* — últimos 30 dias`,
    `• Total de chamados: ${list.length}`,
    `• Dentro do SLA (sobre todos os chamados): ${fmtPct(withinSlaPct)}`,
    `• Tempo médio de solução: ${fmtHours(k.avgSolutionHours)}`,
    `• Categorias críticas: ${crit.length ? crit.join(", ") : "nenhuma"}`,
  ].join("\n");
  return {
    periodDays: 30,
    total: list.length,
    withinSlaPct,
    avgSolutionHours: k.avgSolutionHours,
    criticalCategories: crit,
    text,
  };
}

export function newSchedule(): ReportSchedule {
  return {
    id: `sch_${Date.now().toString(36)}`,
    name: "Relatório semanal",
    active: true,
    frequency: "weekly",
    time: "08:00",
    weekday: 1,
    monthDay: 1,
    recipients: [],
    webhookUrl: "",
  };
}
