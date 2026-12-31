import { personKey } from "./glpi-mapping";
import { SLA_HOURS } from "./metrics";
import { parseHops, pendingHours, wasReopened, type HistoryEvent } from "./ticket-history";
import type { HistoryTicket, Ticket } from "./types";

/**
 * Histórico do chamado lido pela API do GLPI: registro de alterações (glpi_logs) e respostas.
 * Fica guardado à parte, sem textos, para que cada atualização releia só os chamados alterados.
 */
export interface ApiHistory {
  /** Alteração do chamado a que este histórico corresponde. */
  version: string | null;
  status: HistoryEvent[];
  teams: HistoryEvent[];
  people: HistoryEvent[];
  /** Respostas públicas: [momento, usuário do GLPI (0 = desconhecido)]. */
  replies: [at: number, author: number][];
  linked: boolean;
}

/** O que só a busca de chamados informa. */
export interface ApiExtra {
  /** Usuários atribuídos como técnicos. */
  technicians: number[];
  /** Teve uma solução recusada. */
  refused: boolean;
}

export type ApiRow = Record<string, unknown>;

/** Opções de busca do GLPI registradas no histórico: status, equipe e técnico. */
export const LOG_FIELDS = { status: 12, team: 8, technician: 5 } as const;
const REMOVED = 16;

/** Data do GLPI ("AAAA-MM-DD HH:MM:SS", horário de Brasília) em milissegundos. */
const stamp = (v: unknown): number | null => {
  const m = String(v ?? "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  const at = m ? new Date(`${m[1]}T${m[2]}-03:00`).getTime() : NaN;
  return Number.isFinite(at) ? at : null;
};

export const emptyHistory = (version: string | null): ApiHistory => ({
  version,
  status: [],
  teams: [],
  people: [],
  replies: [],
  linked: false,
});

/** Junta uma linha do registro de alterações; as de outros campos são ignoradas. */
export function addLog(h: ApiHistory, row: ApiRow, names: Map<number, string>) {
  const at = stamp(row.date_mod);
  if (at == null) return;
  const field = Number(row.id_search_option);
  if (field === LOG_FIELDS.status) {
    h.status.push({ value: String(row.new_value ?? ""), at });
    return;
  }
  if (field !== LOG_FIELDS.team && field !== LOG_FIELDS.technician) return;
  const removed = Number(row.linked_action) === REMOVED;
  // vem como "Nome (número)"
  const raw = String((removed ? row.old_value : row.new_value) ?? "").trim();
  const m = raw.match(/^(.*?)\s*\((\d+)\)$/s);
  const label = (m?.[1] ?? raw).trim();
  const name =
    field === LOG_FIELDS.technician
      ? (m && names.get(Number(m[2]))) || label
      : label.split(" > ").pop()!.trim();
  if (!name) return;
  (field === LOG_FIELDS.team ? h.teams : h.people).push({
    value: `${removed ? "-" : "+"}${name}`,
    at,
  });
}

/** Junta uma resposta; as privadas não contam. */
export function addReply(h: ApiHistory, row: ApiRow) {
  const at = stamp(row.date);
  if (at == null || Number(row.is_private)) return;
  h.replies.push([at, Number(row.users_id) || 0]);
}

/** Ordem de tempo; no mesmo segundo, vale a ordem em que o GLPI registrou. */
export function sortHistory(h: ApiHistory) {
  for (const list of [h.status, h.teams, h.people]) list.sort((a, b) => a.at - b.at);
  h.replies.sort((a, b) => a[0] - b[0]);
}

/** Preenche no chamado o que depende do histórico, com as mesmas contas da carga pelo PowerDash. */
export function withHistory(
  t: Ticket,
  h: ApiHistory | undefined,
  extra: ApiExtra | undefined,
  now: number,
  /** Técnicos do painel: passar por alguém ou por uma equipe de fora da lista não é transferência. */
  teams: Map<string, string> | null = null,
): HistoryTicket {
  if (!h) return t;
  const opened = new Date(t.openedAt).getTime();
  // o histórico para na solução; em aberto, conta até agora
  const end = t.solutionHours != null ? opened + t.solutionHours * 3_600_000 : now;
  const due = t.dueAt ? new Date(t.dueAt).getTime() : opened + SLA_HOURS * 3_600_000;
  const pending = pendingHours(h.status, end, due);
  const only = (events: HistoryEvent[], keys: Set<string>) =>
    events.filter((e) => keys.has(personKey(e.value.slice(1))));
  const people = teams ? only(h.people, new Set(teams.keys())) : h.people;
  const groups = teams ? only(h.teams, new Set([...teams.values()].map(personKey))) : h.teams;
  const first = h.replies.find(([, author]) => extra?.technicians.includes(author));
  return {
    ...t,
    reopened: !!extra?.refused || wasReopened(h.status),
    pendingHours: pending.total,
    pendingLateHours: pending.late,
    pendingWeekdayHours: pending.weekdays,
    firstReplyAt: first ? new Date(first[0]).toISOString() : null,
    replies: h.replies.length,
    hops: [...parseHops("Equipe", groups, end), ...parseHops("Técnico", people, end)],
    linked: h.linked,
  };
}
