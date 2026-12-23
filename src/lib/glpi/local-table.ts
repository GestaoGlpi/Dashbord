import { ticketStatusLabel } from "./charges";
import { isLate, isSolved } from "./metrics";
import { priorityRank } from "./ticket-fields";
import type { Ticket } from "./types";

/**
 * Tabela "chamados" da cópia local, usada na Central de consultas. Nomes em português e
 * datas em texto no horário de Brasília ("AAAA-MM-DD HH:MM:SS").
 */
export type LocalCell = string | number | null;

export interface LocalColumn {
  name: string;
  type: "TEXT" | "INTEGER" | "REAL";
  description: string;
  get: (t: Ticket, referenceDate: string) => LocalCell;
}

const BRT = -3 * 3_600_000;
export const localTime = (iso: string | null | undefined): string | null => {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms)
    ? new Date(ms + BRT).toISOString().slice(0, 19).replace("T", " ")
    : null;
};
const solvedAt = (t: Ticket) =>
  isSolved(t)
    ? new Date(
        new Date(t.openedAt).getTime() + (t.solutionHours as number) * 3_600_000,
      ).toISOString()
    : null;
const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const opened = (t: Ticket) => localTime(t.openedAt) ?? "";

export const LOCAL_COLUMNS: LocalColumn[] = [
  { name: "id", type: "INTEGER", description: "Número do chamado", get: (t) => t.id },
  { name: "titulo", type: "TEXT", description: "Título", get: (t) => t.title },
  { name: "abertura", type: "TEXT", description: "Data e hora de abertura", get: opened },
  {
    name: "solucao",
    type: "TEXT",
    description: "Data e hora da solução (vazio se em aberto)",
    get: (t) => localTime(solvedAt(t)),
  },
  {
    name: "atualizacao",
    type: "TEXT",
    description: "Última atualização",
    get: (t) => localTime(t.updatedAt),
  },
  {
    name: "prazo",
    type: "TEXT",
    description: "Prazo do SLA no GLPI",
    get: (t) => localTime(t.dueAt),
  },
  {
    name: "situacao",
    type: "TEXT",
    description: "Em aberto ou Solucionado",
    get: (t) => (isSolved(t) ? "Solucionado" : "Em aberto"),
  },
  {
    name: "status",
    type: "TEXT",
    description: "Status do GLPI (Novo, Pendente…)",
    get: ticketStatusLabel,
  },
  { name: "equipe", type: "TEXT", description: "Equipe", get: (t) => t.team },
  { name: "tecnico", type: "TEXT", description: "Técnico", get: (t) => t.technician },
  { name: "categoria", type: "TEXT", description: "Categoria", get: (t) => t.category },
  { name: "cliente", type: "TEXT", description: "Cliente ou entidade", get: (t) => t.client },
  {
    name: "requerente",
    type: "TEXT",
    description: "Quem abriu o chamado",
    get: (t) => t.requester ?? null,
  },
  { name: "prioridade", type: "TEXT", description: "Prioridade", get: (t) => t.priority ?? null },
  {
    name: "prioridade_num",
    type: "INTEGER",
    description: "Prioridade de 1 a 6 (para ordenar)",
    get: (t) => priorityRank(t.priority),
  },
  {
    name: "tipo",
    type: "TEXT",
    description: "Incidente ou Requisição",
    get: (t) => t.type ?? null,
  },
  { name: "localizacao", type: "TEXT", description: "Localização", get: (t) => t.location ?? null },
  {
    name: "horas_solucao",
    type: "REAL",
    description: "Horas até a solução",
    get: (t) => t.solutionHours,
  },
  {
    name: "minutos_primeira_resposta",
    type: "REAL",
    description: "Minutos até a primeira resposta",
    get: (t) => t.firstResponseMin,
  },
  {
    name: "sem_primeira_resposta",
    type: "INTEGER",
    description: "1 = ainda sem primeira resposta",
    get: (t) => (t.awaitingFirstResponse == null ? null : t.awaitingFirstResponse ? 1 : 0),
  },
  {
    name: "fora_do_sla",
    type: "INTEGER",
    description: "1 = fora do SLA",
    get: (t, ref) => (isLate(t, ref) ? 1 : 0),
  },
  {
    name: "reaberto",
    type: "INTEGER",
    description: "1 = reaberto (vazio se a origem não informa)",
    get: (t) => (t.reopened == null ? null : t.reopened ? 1 : 0),
  },
  { name: "dia", type: "TEXT", description: "Dia da abertura", get: (t) => opened(t).slice(0, 10) },
  { name: "mes", type: "TEXT", description: "Mês da abertura", get: (t) => opened(t).slice(0, 7) },
  { name: "ano", type: "INTEGER", description: "Ano", get: (t) => Number(opened(t).slice(0, 4)) },
  {
    name: "hora",
    type: "INTEGER",
    description: "Hora da abertura (0 a 23)",
    get: (t) => Number(opened(t).slice(11, 13)),
  },
  {
    name: "dia_semana",
    type: "TEXT",
    description: "Dia da semana",
    get: (t) => DAYS[new Date(`${opened(t).slice(0, 10)}T12:00:00Z`).getUTCDay()] ?? null,
  },
];

const RESERVED = new Set(LOCAL_COLUMNS.map((c) => c.name));

/** Nome seguro para uma coluna extra da origem. */
export function extraColumnName(raw: string): string {
  const base =
    raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "campo";
  const safe = /^\d/.test(base) ? `c_${base}` : base;
  return RESERVED.has(safe) ? `${safe}_origem` : safe;
}

/** Colunas extras presentes nos chamados (campos que a origem trouxe além dos conhecidos). */
export function extraColumns(tickets: Ticket[]): string[] {
  const names = new Set<string>();
  for (const t of tickets) if (t.extra) for (const k of Object.keys(t.extra)) names.add(k);
  return Array.from(names);
}
