import type { Hop } from "./ticket-history";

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
  /**
   * Prazo de solução definido pelo SLA do GLPI (time_to_resolve, ISO). Quando
   * presente, substitui a regra fixa de 24 h — o GLPI já considera calendário
   * e horário comercial ao calcular esse prazo.
   */
  dueAt?: string | null;
  /** Prioridade ("Muito baixa" a "Crítica"). */
  priority?: string | null;
  /** "Incidente" ou "Requisição". */
  type?: string | null;
  location?: string | null;
  /** Horas em Pendente até a solução (null/undefined = a origem não traz o histórico). */
  pendingHours?: number | null;
  /** Parte do tempo em Pendente que veio depois do prazo. */
  pendingLateHours?: number | null;
  /** Primeira resposta pública do técnico (ISO). */
  firstReplyAt?: string | null;
  /** Respostas públicas no chamado (null/undefined = desconhecido). */
  replies?: number | null;
  /** Trocas de equipe e de técnico (null/undefined = desconhecido). */
  hops?: Hop[] | null;
  /** Vinculado a outro chamado (ex.: duplicado), fora dos comparativos de técnicos. */
  linked?: boolean;
  /** Campos a mais que a origem trouxe, disponíveis na Central de consultas. */
  extra?: Record<string, string | number | boolean | null>;
  /** Status do GLPI (1 Novo, 2 Atribuído, 3 Planejado, 4 Pendente, 5 Solucionado, 6 Fechado). */
  glpiStatus?: number | null;
  /** Em aberto e ainda sem primeira resposta/atendimento (null = desconhecido). */
  awaitingFirstResponse?: boolean | null;
}

/**
 * Chamado com o que só o histórico de status permite calcular. Chamados guardados antes deste
 * campo existir continuam válidos (undefined).
 */
export interface HistoryTicket extends Ticket {
  /** Horas em Pendente até a solução, sem sábados e domingos. */
  pendingWeekdayHours?: number | null;
}

export type DatasetSource = "none" | "csv" | "glpi-api" | "glpi-sql" | "json";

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
  technician: string;
  category: string;
  client: string;
  priority: string;
  type: string;
  location: string;
}

export const ALL = "__all__";

export const EMPTY_FILTERS: DashboardFilters = {
  months: [],
  range: null,
  team: ALL,
  technician: ALL,
  category: ALL,
  client: ALL,
  priority: ALL,
  type: ALL,
  location: ALL,
};
