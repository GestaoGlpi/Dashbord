import { plural } from "@/lib/utils";
import {
  addDays,
  computeKpis,
  dayKey,
  inRange,
  monthEnd,
  parseDay,
  previousRange,
  sameDayIn,
  shiftMonth,
  type Kpis,
} from "./metrics";
import { groupKey, metricValue, type GroupBy, type MetricId, type WidgetWidth } from "./widgets";
import type { DateRange, Ticket } from "./types";

export type ComparePreset = "week" | "month" | "last30" | "yoy" | "custom";

export const PRESET_LABELS: Record<ComparePreset, string> = {
  week: "Semana atual × anterior",
  month: "Mês atual × anterior",
  last30: "Últimos 30 dias × 30 anteriores",
  yoy: "Mesmo mês no ano passado",
  custom: "Personalizado",
};

export interface ComparePeriods {
  a: DateRange;
  b: DateRange;
}

/**
 * Períodos dos atalhos, a partir da data de referência do conjunto de dados. A semana ou o mês em
 * andamento vai até hoje, contra os mesmos dias da referência.
 */
export function presetPeriods(
  preset: Exclude<ComparePreset, "custom">,
  referenceDate: string,
): ComparePeriods {
  const ref = new Date(referenceDate);
  const today = dayKey(ref);
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;
  switch (preset) {
    case "week": {
      // semana iniciando na segunda-feira
      const start = addDays(today, -((ref.getDay() + 6) % 7));
      return {
        a: { start, end: today },
        b: { start: addDays(start, -7), end: addDays(today, -7) },
      };
    }
    case "month":
      return {
        a: { start: monthStart, end: today },
        b: previousRange(monthStart, monthEnd(month), today),
      };
    case "last30":
      return {
        a: { start: addDays(today, -29), end: today },
        b: { start: addDays(today, -59), end: addDays(today, -30) },
      };
    case "yoy": {
      const before = shiftMonth(month, -12);
      return {
        a: { start: monthStart, end: today },
        b: {
          start: `${before}-01`,
          end: today === monthEnd(month) ? monthEnd(before) : sameDayIn(before, today),
        },
      };
    }
  }
}

export function ticketsIn(tickets: Ticket[], range: DateRange): Ticket[] {
  return tickets.filter((t) => inRange(t.openedAt, range));
}

/** Variação percentual; null quando B é zero (evita divisão por zero). */
export function pctChange(a: number | null, b: number | null): number | null {
  if (a == null || b == null || b === 0) return null;
  return ((a - b) / Math.abs(b)) * 100;
}

export function diff(a: number | null, b: number | null): number | null {
  if (a == null || b == null) return null;
  return a - b;
}

export interface KpiComparison {
  key: "total" | "slaPct" | "avgSolutionHours" | "avgFirstResponseMin";
  label: string;
  a: number | null;
  b: number | null;
  diff: number | null;
  pct: number | null;
  /** true quando valor maior é melhor */
  higherIsBetter: boolean;
  unit: "count" | "pp" | "hours" | "minutes";
}

export function compareKpis(a: Kpis, b: Kpis): KpiComparison[] {
  const row = (
    key: KpiComparison["key"],
    label: string,
    higherIsBetter: boolean,
    unit: KpiComparison["unit"],
  ): KpiComparison => ({
    key,
    label,
    a: a[key],
    b: b[key],
    diff: diff(a[key], b[key]),
    pct: pctChange(a[key], b[key]),
    higherIsBetter,
    unit,
  });
  return [
    row("total", "Total de chamados", false, "count"),
    row("slaPct", "% dentro do SLA", true, "pp"),
    row("avgSolutionHours", "Solução média", false, "hours"),
    row("avgFirstResponseMin", "Primeira resposta média", false, "minutes"),
  ];
}

export interface GroupComparisonRow {
  group: string;
  a: number;
  b: number;
  diff: number;
  pct: number | null;
}

/** Comparação agrupada, limitada aos 12 grupos de maior volume combinado. */
export function groupedComparison(
  a: Ticket[],
  b: Ticket[],
  groupBy: GroupBy,
  metric: MetricId,
  referenceDate: string,
  limit = 12,
): GroupComparisonRow[] {
  const volume = new Map<string, number>();
  for (const t of [...a, ...b]) {
    const k = groupKey(t, groupBy);
    volume.set(k, (volume.get(k) ?? 0) + 1);
  }
  const groups = Array.from(volume)
    .sort((x, y) => y[1] - x[1])
    .slice(0, limit)
    .map(([k]) => k);
  return groups.map((g) => {
    const va = metricValue(
      a.filter((t) => groupKey(t, groupBy) === g),
      metric,
      referenceDate,
    );
    const vb = metricValue(
      b.filter((t) => groupKey(t, groupBy) === g),
      metric,
      referenceDate,
    );
    return { group: g, a: va, b: vb, diff: va - vb, pct: pctChange(va, vb) };
  });
}

export interface TrendPoint {
  day: number;
  label: string;
  a: number | null;
  b: number | null;
}

/**
 * Linha de tendência alinhada pelo dia transcorrido (Dia 1 de A × Dia 1 de B).
 * A parte que excede o período mais curto recebe valor ausente (null), não zero.
 */
export function alignedTrend(
  tickets: Ticket[],
  periods: ComparePeriods,
  metric: MetricId,
  referenceDate: string,
): TrendPoint[] {
  const len = (r: DateRange) =>
    Math.round((parseDay(r.end).getTime() - parseDay(r.start).getTime()) / 86_400_000) + 1;
  const la = len(periods.a);
  const lb = len(periods.b);
  const points: TrendPoint[] = [];
  const byDay = (range: DateRange, i: number) => {
    const day = addDays(range.start, i);
    return tickets.filter((t) => dayKey(t.openedAt) === day);
  };
  for (let i = 0; i < Math.max(la, lb); i++) {
    points.push({
      day: i + 1,
      label: `Dia ${i + 1}`,
      a: i < la ? metricValue(byDay(periods.a, i), metric, referenceDate) : null,
      b: i < lb ? metricValue(byDay(periods.b, i), metric, referenceDate) : null,
    });
  }
  return points;
}

/** Menor melhora que vira destaque: 1 ponto percentual de SLA ou 1 hora na solução média. */
const MIN_SLA_GAIN = 1;
const MIN_HOURS_GAIN = 1;

export interface Highlight {
  group: string;
  text: string;
}

/**
 * Maior Evolução: prioriza melhora de SLA e, depois, redução do tempo de solução. Ignora melhoras
 * mínimas e nunca repete a equipe que pede atenção.
 * Ponto de Atenção: prioriza aumento de chamados fora do SLA e, depois, aumento de volume.
 */
export function highlights(
  a: Ticket[],
  b: Ticket[],
  groupBy: GroupBy,
  referenceDate: string,
): { best: Highlight | null; attention: Highlight | null } {
  const groups = Array.from(new Set([...a, ...b].map((t) => groupKey(t, groupBy))));
  const stats = groups.map((g) => {
    const ka = computeKpis(
      a.filter((t) => groupKey(t, groupBy) === g),
      referenceDate,
    );
    const kb = computeKpis(
      b.filter((t) => groupKey(t, groupBy) === g),
      referenceDate,
    );
    return {
      g,
      slaDelta: diff(ka.slaPct, kb.slaPct),
      solDelta: diff(ka.avgSolutionHours, kb.avgSolutionHours),
      lateDelta: ka.late - kb.late,
      volDelta: ka.total - kb.total,
    };
  });

  const worstLate = stats
    .filter((s) => s.lateDelta > 0)
    .sort((x, y) => y.lateDelta - x.lateDelta)[0];
  const worstVol = stats.filter((s) => s.volDelta > 0).sort((x, y) => y.volDelta - x.volDelta)[0];
  const attention = worstLate
    ? { group: worstLate.g, text: `+${plural(worstLate.lateDelta, "chamado")} fora do SLA` }
    : worstVol
      ? { group: worstVol.g, text: `+${plural(worstVol.volDelta, "chamado")} no volume` }
      : null;

  const others = stats.filter((s) => s.g !== attention?.group);
  const bestSla = others
    .filter((s) => (s.slaDelta ?? 0) >= MIN_SLA_GAIN)
    .sort((x, y) => (y.slaDelta ?? 0) - (x.slaDelta ?? 0))[0];
  const bestSol = others
    .filter((s) => (s.solDelta ?? 0) <= -MIN_HOURS_GAIN)
    .sort((x, y) => (x.solDelta ?? 0) - (y.solDelta ?? 0))[0];
  const best = bestSla
    ? { group: bestSla.g, text: `SLA subiu ${bestSla.slaDelta!.toFixed(1).replace(".", ",")} p.p.` }
    : bestSol
      ? {
          group: bestSol.g,
          text: `Solução média caiu ${Math.abs(bestSol.solDelta!).toFixed(1).replace(".", ",")} h`,
        }
      : null;

  return { best, attention };
}

// ---------------------------------------------------------------------------
// Gráficos comparativos personalizados
// ---------------------------------------------------------------------------

export type CompareChartType = "bars" | "trend" | "table";

export const COMPARE_CHART_LABELS: Record<CompareChartType, string> = {
  bars: "Barras duplas",
  trend: "Linhas de tendência",
  table: "Tabela detalhada",
};

export interface ComparisonChart {
  id: string;
  title: string;
  metric: MetricId;
  groupBy: GroupBy;
  type: CompareChartType;
  height: number;
  width?: WidgetWidth;
}

export const DEFAULT_COMPARISON_CHARTS: ComparisonChart[] = [
  {
    id: "cmp_default_team",
    title: "Comparação por Equipe",
    metric: "count",
    groupBy: "team",
    type: "bars",
    height: 360,
  },
];
