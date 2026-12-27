import { hoursBetween, isLate, isSolved } from "./metrics";
import { glpiTicketUrl } from "./operations";
import { isPriorityClient, type PriorityRule } from "./priority-clients";
import type { Ticket } from "./types";

/** Alertas automáticos (avaliados pelo serviço de agendamento a cada execução). */
export type AlertKind = "priority_client" | "sla_breach" | "aging" | "open_queue";

export interface AlertRule {
  id: string;
  name: string;
  active: boolean;
  kind: AlertKind;
  /** aging: horas em aberto; open_queue: quantidade de chamados em aberto. */
  threshold: number;
  /** Restringe a uma equipe (null = todas). */
  team: string | null;
  webhookUrl: string;
  emails: string[];
  /** open_queue: intervalo mínimo entre avisos, em minutos. */
  cooldownMin: number;
}

export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  priority_client: "Cliente prioritário abriu chamado",
  sla_breach: "Chamado estourou o SLA",
  aging: "Chamado em aberto há muito tempo",
  open_queue: "Fila de abertos acima do limite",
};

export function newPriorityAlertRule(): AlertRule {
  return { ...newAlertRule(), name: "Cliente prioritário", kind: "priority_client" };
}

export function newAlertRule(): AlertRule {
  return {
    id: `al_${Date.now().toString(36)}`,
    name: "SLA estourado",
    active: true,
    kind: "sla_breach",
    threshold: 48,
    team: null,
    webhookUrl: "",
    emails: [],
    cooldownMin: 60,
  };
}

export interface AlertEvaluation {
  /** Chaves a registrar como notificadas. */
  keys: string[];
  title: string;
  text: string;
  count: number;
}

const MAX_LISTED = 15;

function listTickets(tickets: Ticket[], now: Date, glpiBaseUrl: string, showClient = false) {
  const lines = tickets.slice(0, MAX_LISTED).map((t) => {
    const h = hoursBetween(t.openedAt, now).toFixed(0);
    const link = glpiTicketUrl(glpiBaseUrl, t.id);
    return `• #${t.id} ${t.title} — ${showClient ? `${t.client} · ` : ""}${t.team} · ${t.technician} · ${h} h em aberto${link ? `\n  ${link}` : ""}`;
  });
  if (tickets.length > MAX_LISTED)
    lines.push(`… e mais ${tickets.length - MAX_LISTED} chamado(s).`);
  return lines.join("\n");
}

/**
 * Avalia uma regra. `notified` contém as chaves já avisadas (com a data do aviso).
 * Retorna null quando não há nada novo a avisar.
 */
export function evaluateAlert(
  rule: AlertRule,
  tickets: Ticket[],
  now: Date,
  notified: Map<string, string>,
  glpiBaseUrl = "",
  priority: PriorityRule | null = null,
): AlertEvaluation | null {
  if (!rule.active) return null;
  const open = tickets.filter((t) => !isSolved(t) && (!rule.team || t.team === rule.team));
  const scope = rule.team ? ` (equipe ${rule.team})` : "";
  if (rule.kind === "open_queue") {
    if (open.length <= rule.threshold) return null;
    const last = notified.get("queue");
    if (last && now.getTime() - new Date(last).getTime() < rule.cooldownMin * 60_000) return null;
    const oldest = [...open].sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    return {
      keys: ["queue"],
      count: open.length,
      title: `${rule.name}: ${open.length} chamados em aberto${scope}`,
      text: `*${rule.name}*\nHá ${open.length} chamados em aberto${scope}, acima do limite de ${rule.threshold}.\n\nMais antigos:\n${listTickets(oldest, now, glpiBaseUrl)}`,
    };
  }
  const hits =
    rule.kind === "priority_client"
      ? open.filter((t) => isPriorityClient(t, priority))
      : rule.kind === "sla_breach"
        ? open.filter((t) => isLate(t, now))
        : open.filter((t) => hoursBetween(t.openedAt, now) > rule.threshold);
  const fresh = hits
    .filter((t) => !notified.has(String(t.id)))
    .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  if (!fresh.length) return null;
  if (rule.kind === "priority_client" && priority) {
    const names = Array.from(new Set(fresh.map((t) => t.client))).join(", ");
    return {
      keys: fresh.map((t) => String(t.id)),
      count: fresh.length,
      title: `URGENTE: ${fresh.length} chamado(s) de ${names}`.slice(0, 200),
      text: `*URGENTE · ${rule.name}*\nResolver em até ${priority.resolveHours} h desde a abertura${scope}:\n\n${listTickets(fresh, now, glpiBaseUrl, true)}`,
    };
  }
  const what =
    rule.kind === "sla_breach" ? "estourou o SLA" : `está em aberto há mais de ${rule.threshold} h`;
  return {
    keys: fresh.map((t) => String(t.id)),
    count: fresh.length,
    title: `${rule.name}: ${fresh.length} chamado(s)${scope}`,
    text: `*${rule.name}*\n${fresh.length} chamado(s) ${what}${scope}:\n\n${listTickets(fresh, now, glpiBaseUrl)}`,
  };
}
