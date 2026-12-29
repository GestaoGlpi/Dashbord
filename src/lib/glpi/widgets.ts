import { formatMonth, isLate, isSolved, monthKey, avg } from "./metrics";
import { applyQuery } from "./query";
import type { Ticket } from "./types";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type MetricId =
  | "count"
  | "sla_pct"
  | "avg_solution"
  | "avg_first_response"
  | "open"
  | "late"
  | "reopen_pct"
  | "reopened";

export type GroupBy =
  | "none"
  | "month"
  | "client"
  | "category"
  | "team"
  | "technician"
  | "status"
  | "requester"
  | "priority"
  | "type"
  | "location";

export type MetricChartType = "bar" | "barh" | "line" | "area" | "donut" | "table" | "kpi";
export type SqlChartType = "table" | "bar" | "line" | "pie" | "kpi" | "heatmap";

export type WidgetWidth = "sm" | "md" | "lg" | "full";

export interface VisualFilters {
  team: string[];
  category: string[];
  client: string[];
  status: "all" | "open" | "solved";
  sla: "all" | "in" | "out";
  /** Filtro adicional pela linguagem de pesquisa da aplicação. */
  query: string;
}

export const EMPTY_VISUAL_FILTERS: VisualFilters = {
  team: [],
  category: [],
  client: [],
  status: "all",
  sla: "all",
  query: "",
};

interface WidgetBase {
  id: string;
  title: string;
  width: WidgetWidth;
  /** Altura do corpo do gráfico, em pixels. */
  height: number;
}

export interface MetricWidget extends WidgetBase {
  kind: "metric";
  chart: MetricChartType;
  metric: MetricId;
  groupBy: GroupBy;
  /** Limite de itens (0 = sem limite). */
  limit: number;
  filters: VisualFilters;
}

/** Opções comuns a SQL e JSON. */
interface TabularOptions {
  /** Colunas com números de chamado (vazio = detecção automática). */
  ticketColumns?: string[];
  /** Indicadores: como resumir cada coluna (padrão: soma). */
  kpiMode?: "count" | "sum" | "avg" | "first" | "last";
}

export interface SqlWidget extends WidgetBase, TabularOptions {
  kind: "sql";
  chart: SqlChartType;
  sql: string;
  /** Coluna de rótulo (eixo X / fatias). */
  labelColumn?: string;
  /** Coluna(s) numérica(s). */
  valueColumns?: string[];
}

/** Fonte JSON externa (ex.: PowerDash do GLPI), buscada pelo servidor da aplicação. */
export interface JsonWidget extends WidgetBase, TabularOptions {
  /** Recortar as linhas pelos filtros do painel (período, equipe, cliente). Padrão: sim. */
  applyFilters?: boolean;
  kind: "json";
  chart: SqlChartType;
  /** Fontes da biblioteca (Configurações → Fontes JSON). Várias = gráfico combinado. */
  sourceIds?: string[];
  /** Ao combinar fontes: posição da coluna numérica usada de cada fonte. */
  valueIndex?: number;
  /** URL avulsa (gráficos antigos); novos gráficos usam a biblioteca. */
  url: string;
  /**
   * Tabela comparativa: a fonte traz uma linha por chamado (com data) e o painel
   * agrupa, calcula médias e compara o período escolhido com o anterior.
   */
  compare?: { groupBy?: string[]; countColumn?: string | null } | null;
  labelColumn?: string;
  valueColumns?: string[];
}

/** Resultado de uma consulta salva na Central de consultas (cópia local dos chamados). */
export interface QueryWidget extends WidgetBase, TabularOptions {
  kind: "query";
  queryId: string;
  chart: SqlChartType;
  labelColumn?: string;
  valueColumns?: string[];
}

/** Título que agrupa os gráficos seguintes, até a próxima seção. */
export interface SectionWidget {
  id: string;
  kind: "section";
  title: string;
  description?: string;
}

/** Itens que são gráficos (tudo, menos os títulos de seção). */
export type ChartWidget = MetricWidget | SqlWidget | JsonWidget | QueryWidget;
export type Widget = ChartWidget | SectionWidget;

export interface Panel {
  id: string;
  name: string;
  description?: string;
  visibility: "public" | "private";
  widgets: Widget[];
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Catálogos
// ---------------------------------------------------------------------------

export const METRICS: Record<
  MetricId,
  { label: string; unit: "count" | "pct" | "hours" | "minutes"; help: string }
> = {
  count: {
    label: "Total de chamados",
    unit: "count",
    help: "Quantidade de chamados abertos no período.",
  },
  sla_pct: {
    label: "% dentro do SLA",
    unit: "pct",
    help: "Entre os chamados solucionados, a porcentagem resolvida em até 24 horas.",
  },
  avg_solution: {
    label: "Tempo médio de solução",
    unit: "hours",
    help: "Média de horas entre abertura e solução, considerando apenas chamados com solução informada.",
  },
  avg_first_response: {
    label: "Tempo médio de primeira resposta",
    unit: "minutes",
    help: "Média de minutos até a primeira resposta. Importações podem usar 30 min quando o valor não foi informado.",
  },
  open: { label: "Chamados em aberto", unit: "count", help: "Chamados ainda não solucionados." },
  late: {
    label: "Chamados fora do SLA",
    unit: "count",
    help: "Solucionados acima de 24 h, ou em aberto há mais de 24 h na data de referência.",
  },
  reopen_pct: {
    label: "% de reabertura",
    unit: "pct",
    help: "Entre os chamados com histórico de reabertura conhecido, a porcentagem reaberta.",
  },
  reopened: {
    label: "Chamados reabertos",
    unit: "count",
    help: "Chamados identificados como reabertos.",
  },
};

export const isTimeMetric = (m: MetricId) => ["hours", "minutes"].includes(METRICS[m].unit);

export const GROUP_BY_LABELS: Record<GroupBy, string> = {
  none: "Sem agrupamento",
  month: "Mês",
  client: "Cliente",
  category: "Categoria",
  team: "Equipe",
  technician: "Técnico",
  status: "Status",
  requester: "Requerente",
  priority: "Prioridade",
  type: "Tipo",
  location: "Localização",
};

export const METRIC_CHART_LABELS: Record<MetricChartType, string> = {
  bar: "Barras verticais",
  barh: "Barras horizontais",
  line: "Linha",
  area: "Área",
  donut: "Rosca",
  table: "Tabela",
  kpi: "Número/KPI",
};

export const SQL_CHART_LABELS: Record<SqlChartType, string> = {
  table: "Tabela",
  bar: "Barras",
  line: "Linhas",
  pie: "Pizza/rosca",
  kpi: "Indicadores (quadrados)",
  heatmap: "Mapa de calor",
};

export const WIDTH_LABELS: Record<WidgetWidth, string> = {
  sm: "Pequeno (1/3)",
  md: "Médio (1/2)",
  lg: "Grande (2/3)",
  full: "Largura total",
};

export const WIDTH_CLASSES: Record<WidgetWidth, string> = {
  sm: "lg:col-span-2",
  md: "lg:col-span-3",
  lg: "lg:col-span-4",
  full: "lg:col-span-6",
};

export const HEIGHT_PRESETS = [
  { label: "Compacto", value: 260 },
  { label: "Padrão", value: 360 },
  { label: "Alto", value: 480 },
  { label: "Expandido", value: 600 },
] as const;

export const DEFAULT_HEIGHT = 360;

/** Normaliza altura personalizada: positiva e inteira. Retorna null se inválida. */
export function normalizeHeight(input: string | number): number | null {
  const n = typeof input === "number" ? input : Number(String(input).replace(",", ".").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

// ---------------------------------------------------------------------------
// Filtros e agregação
// ---------------------------------------------------------------------------

export function applyVisualFilters(
  tickets: Ticket[],
  f: VisualFilters,
  referenceDate: string,
): Ticket[] {
  let list = tickets.filter((t) => {
    if (f.team.length && !f.team.includes(t.team)) return false;
    if (f.category.length && !f.category.includes(t.category)) return false;
    if (f.client.length && !f.client.includes(t.client)) return false;
    if (f.status === "open" && isSolved(t)) return false;
    if (f.status === "solved" && !isSolved(t)) return false;
    if (f.sla !== "all") {
      const late = isLate(t, referenceDate);
      if (f.sla === "out" && !late) return false;
      if (f.sla === "in" && late) return false;
    }
    return true;
  });
  if (f.query.trim()) list = applyQuery(list, f.query, referenceDate);
  return list;
}

export function groupKey(t: Ticket, g: GroupBy): string {
  switch (g) {
    case "month":
      return monthKey(t.openedAt);
    case "client":
      return t.client;
    case "category":
      return t.category;
    case "team":
      return t.team;
    case "technician":
      return t.technician;
    case "status":
      return t.status;
    case "requester":
      return t.requester || "Não informado";
    case "priority":
      return t.priority || "Não informado";
    case "type":
      return t.type || "Não informado";
    case "location":
      return t.location || "Não informado";
    default:
      return "Total";
  }
}

/**
 * Chamados que dão origem a uma métrica (usado no detalhamento).
 * - abertos: não solucionados; fora do SLA: atrasados; reabertura: reabertos;
 * - média de solução e SLA: chamados com solução informada.
 */
export function ticketsForMetric(
  tickets: Ticket[],
  metric: MetricId,
  referenceDate: string,
): Ticket[] {
  switch (metric) {
    case "open":
      return tickets.filter((t) => !isSolved(t));
    case "late":
      return tickets.filter((t) => isLate(t, referenceDate));
    case "reopened":
    case "reopen_pct":
      return tickets.filter((t) => t.reopened === true);
    case "avg_solution":
    case "sla_pct":
      return tickets.filter(isSolved);
    default:
      return tickets;
  }
}

/** Valor numérico da métrica. Observação: reabertura sem histórico retorna 0 (ver `reopenCoverage`). */
export function metricValue(tickets: Ticket[], metric: MetricId, referenceDate: string): number {
  switch (metric) {
    case "count":
      return tickets.length;
    case "open":
      return tickets.filter((t) => !isSolved(t)).length;
    case "late":
      return tickets.filter((t) => isLate(t, referenceDate)).length;
    case "reopened":
      return tickets.filter((t) => t.reopened === true).length;
    case "sla_pct": {
      const solved = tickets.filter(isSolved);
      return solved.length
        ? (solved.filter((t) => !isLate(t, referenceDate)).length / solved.length) * 100
        : 0;
    }
    case "avg_solution":
      return avg(tickets.filter(isSolved).map((t) => t.solutionHours as number)) ?? 0;
    case "avg_first_response":
      return avg(tickets.map((t) => t.firstResponseMin)) ?? 0;
    case "reopen_pct": {
      const known = tickets.filter((t) => typeof t.reopened === "boolean");
      return known.length ? (known.filter((t) => t.reopened).length / known.length) * 100 : 0;
    }
  }
}

export interface AggregateRow {
  key: string;
  label: string;
  value: number;
  /** Chamados do grupo (base para o detalhamento). */
  tickets: Ticket[];
}

export interface AggregateResult {
  rows: AggregateRow[];
  /** Chamados com histórico de reabertura conhecido. */
  reopenCoverage: number;
  warning?: string;
  total: number;
}

export function aggregate(
  tickets: Ticket[],
  w: Pick<MetricWidget, "metric" | "groupBy" | "limit" | "filters">,
  referenceDate: string,
): AggregateResult {
  const filtered = applyVisualFilters(tickets, w.filters, referenceDate);
  const groups = new Map<string, Ticket[]>();
  for (const t of filtered) {
    const k = groupKey(t, w.groupBy);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  let rows: AggregateRow[] = Array.from(groups, ([key, list]) => ({
    key,
    label: w.groupBy === "month" ? formatMonth(key) : key,
    value: metricValue(list, w.metric, referenceDate),
    tickets: list,
  }));
  if (w.groupBy === "month") rows.sort((a, b) => a.key.localeCompare(b.key));
  else rows.sort((a, b) => b.value - a.value);
  if (w.limit > 0 && w.groupBy !== "month") rows = rows.slice(0, w.limit);
  if (w.limit > 0 && w.groupBy === "month") rows = rows.slice(-w.limit);

  const reopenCoverage = filtered.filter((t) => typeof t.reopened === "boolean").length;
  let warning: string | undefined;
  if ((w.metric === "reopen_pct" || w.metric === "reopened") && reopenCoverage === 0) {
    warning =
      "Sem histórico de reabertura nos dados carregados. Zero aqui não prova ausência de reaberturas.";
  } else if (
    (w.metric === "reopen_pct" || w.metric === "reopened") &&
    reopenCoverage < filtered.length
  ) {
    warning = `Histórico de reabertura disponível para ${reopenCoverage} de ${filtered.length} chamados.`;
  }
  return { rows, reopenCoverage, warning, total: filtered.length };
}

export function formatMetric(value: number | null | undefined, metric: MetricId): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const unit = METRICS[metric].unit;
  const n = (d: number) =>
    value.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  if (unit === "pct") return `${n(1)}%`;
  if (unit === "hours") return `${n(1)} h`;
  if (unit === "minutes") return `${n(0)} min`;
  return n(0);
}

// ---------------------------------------------------------------------------
// Modelos prontos
// ---------------------------------------------------------------------------

export interface WidgetTemplate {
  id: string;
  name: string;
  description: string;
  config: Pick<MetricWidget, "title" | "chart" | "metric" | "groupBy" | "limit" | "filters">;
}

export const WIDGET_TEMPLATES: WidgetTemplate[] = [
  {
    id: "volume-team",
    name: "Volume de Chamados por Equipe",
    description: "Quantos chamados cada equipe recebeu no período.",
    config: {
      title: "Volume de Chamados por Equipe",
      chart: "bar",
      metric: "count",
      groupBy: "team",
      limit: 0,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
  {
    id: "sla-category",
    name: "Cumprimento de SLA por Categoria",
    description: "Percentual resolvido em até 24 h, por categoria.",
    config: {
      title: "Cumprimento de SLA por Categoria",
      chart: "barh",
      metric: "sla_pct",
      groupBy: "category",
      limit: 0,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
  {
    id: "late-critical",
    name: "Chamados Fora do Prazo (Críticos)",
    description: "Chamados que ultrapassaram 24 h, por categoria.",
    config: {
      title: "Chamados Fora do Prazo (Críticos)",
      chart: "table",
      metric: "late",
      groupBy: "category",
      limit: 0,
      filters: { ...EMPTY_VISUAL_FILTERS, sla: "out" },
    },
  },
  {
    id: "solution-tech",
    name: "Tempo Médio de Solução por Técnico",
    description: "Horas médias até a solução, por técnico.",
    config: {
      title: "Tempo Médio de Solução por Técnico",
      chart: "barh",
      metric: "avg_solution",
      groupBy: "technician",
      limit: 0,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
  {
    id: "reopen-team",
    name: "Taxa de Reabertura por Equipe",
    description: "Percentual de chamados reabertos, por equipe.",
    config: {
      title: "Taxa de Reabertura por Equipe",
      chart: "bar",
      metric: "reopen_pct",
      groupBy: "team",
      limit: 0,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
  {
    id: "first-response",
    name: "Tempo Médio de Primeira Resposta",
    description: "Evolução mensal do tempo até a primeira resposta.",
    config: {
      title: "Tempo Médio de Primeira Resposta",
      chart: "line",
      metric: "avg_first_response",
      groupBy: "month",
      limit: 0,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
  {
    id: "top-requesters",
    name: "Top Requerentes",
    description: "Os cinco solicitantes/departamentos com mais chamados.",
    config: {
      title: "Top Requerentes",
      chart: "barh",
      metric: "count",
      groupBy: "requester",
      limit: 5,
      filters: EMPTY_VISUAL_FILTERS,
    },
  },
];

export function newId(prefix = "w"): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function newMetricWidget(partial?: Partial<MetricWidget>): MetricWidget {
  return {
    id: newId(),
    kind: "metric",
    title: "Novo gráfico",
    chart: "bar",
    metric: "count",
    groupBy: "team",
    limit: 0,
    filters: EMPTY_VISUAL_FILTERS,
    width: "md",
    height: DEFAULT_HEIGHT,
    ...partial,
  };
}

export function newSqlWidget(partial?: Partial<SqlWidget>): SqlWidget {
  return {
    id: newId(),
    kind: "sql",
    title: "Consulta SQL",
    chart: "table",
    sql: "SELECT status, COUNT(*) AS total\nFROM glpi_tickets\nWHERE is_deleted = 0\nGROUP BY status",
    width: "md",
    height: DEFAULT_HEIGHT,
    ...partial,
  };
}

/** Move um item dentro da lista: início, cima, baixo, fim. */
export function moveItem<T>(list: T[], index: number, to: "first" | "up" | "down" | "last"): T[] {
  const next = [...list];
  const [item] = next.splice(index, 1);
  const target =
    to === "first"
      ? 0
      : to === "last"
        ? next.length
        : to === "up"
          ? Math.max(0, index - 1)
          : Math.min(next.length, index + 1);
  next.splice(target, 0, item);
  return next;
}

export function newQueryWidget(partial?: Partial<QueryWidget>): QueryWidget {
  return {
    id: newId(),
    kind: "query",
    title: "Consulta",
    chart: "table",
    queryId: "",
    width: "full",
    height: DEFAULT_HEIGHT,
    ...partial,
  };
}

export function newJsonWidget(partial?: Partial<JsonWidget>): JsonWidget {
  return {
    id: newId(),
    kind: "json",
    title: "Fonte JSON",
    chart: "table",
    url: "",
    width: "full",
    height: DEFAULT_HEIGHT,
    ...partial,
  };
}
