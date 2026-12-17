export type TicketStatus = "Solucionado" | "Em aberto";

/** Modelo comum de chamado usado pelos indicadores automáticos. */
export interface Ticket {
  /** Número do chamado. */
  id: number;
  /** Descrição resumida. */
  title: string;
  /** Data/hora de criação (ISO 8601). */
  openedAt: string;
  /** Tempo de primeira resposta, em minutos. */
  firstResponseMin: number;
  /** Tempo de solução, em horas; null quando ainda não solucionado. */
  solutionHours: number | null;
  status: TicketStatus;
  team: string;
  technician: string;
  category: string;
  client: string;
  /** Solicitante/departamento (opcional). */
  requester?: string | null;
  /** Indica se houve reabertura; null/undefined = histórico desconhecido. */
  reopened?: boolean | null;
  /** Data de última modificação no GLPI (usada na atualização incremental). */
  updatedAt?: string | null;
}

export type DatasetSource = "sample" | "csv" | "glpi-api";

export interface Dataset {
  source: DatasetSource;
  /** Identificação (ex.: nome do arquivo, URL do GLPI). */
  label?: string;
  /** Data de referência para cálculos de SLA de chamados em aberto (ISO). */
  referenceDate: string;
  /** Cobertura inicial do histórico (ISO). */
  coverageStart?: string | null;
  /** Data da última sincronização (ISO). */
  syncedAt?: string | null;
  tickets: Ticket[];
}

export interface DateRange {
  /** YYYY-MM-DD inclusive */
  start: string;
  /** YYYY-MM-DD inclusive */
  end: string;
}

export interface DashboardFilters {
  /** Meses selecionados no formato YYYY-MM. Vazio = todos. */
  months: string[];
  /** Intervalo exato de dias; quando presente, substitui `months`. */
  range: DateRange | null;
  team: string;
  client: string;
}

export const ALL = "__all__";

export const EMPTY_FILTERS: DashboardFilters = { months: [], range: null, team: ALL, client: ALL };
