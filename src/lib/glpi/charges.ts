import { SLA_HOURS } from "./metrics";
import { isPriorityClient, type PriorityRule } from "./priority-clients";
import type { Ticket } from "./types";

/**
 * Cobrança de chamados: regras que apontam chamados em aberto parados, sem primeira
 * resposta ou com SLA perto de vencer/vencido, e os modelos de mensagem de cobrança.
 * Funções puras — usadas pela interface e testadas isoladamente.
 */

export type ChargeLevel = "ok" | "attention" | "critical";

export interface ChargeConfig {
  /** Sem atualização (última modificação no GLPI) há pelo menos N horas. */
  staleAttentionHours: number;
  staleCriticalHours: number;
  /** Em aberto sem primeira resposta há pelo menos N horas. */
  firstResponseAttentionHours: number;
  firstResponseCriticalHours: number;
  /** Atenção quando já se passou esta porcentagem do prazo do SLA. */
  slaWarningPct: number;
  /** Não cobrar de novo antes de N horas (apenas aviso; não bloqueia). */
  cooldownHours: number;
  /** Chamados "Pendente" no GLPI (aguardando o solicitante) não contam como parados. */
  ignorePending: boolean;
  /** Modelo para um chamado. */
  template: string;
  /** Modelo para cobrança em lote (vários chamados do mesmo técnico/equipe). */
  batchTemplate: string;
  /** Linha de cada chamado no lote. */
  batchItemTemplate: string;
}

export const CHARGE_VARIABLES: { key: string; label: string }[] = [
  { key: "id", label: "Nº do chamado" },
  { key: "titulo", label: "Título" },
  { key: "categoria", label: "Categoria" },
  { key: "cliente", label: "Cliente" },
  { key: "tecnico", label: "Técnico responsável" },
  { key: "equipe", label: "Equipe" },
  { key: "status", label: "Status atual" },
  { key: "tempo_aberto", label: "Tempo em aberto" },
  { key: "tempo_parado", label: "Tempo sem atualização" },
  { key: "motivos", label: "Motivos do alerta" },
  { key: "prazo", label: "Prazo do SLA" },
  { key: "link", label: "Link do chamado no GLPI" },
];

export const DEFAULT_CHARGE_CONFIG: ChargeConfig = {
  staleAttentionHours: 24,
  staleCriticalHours: 72,
  firstResponseAttentionHours: 2,
  firstResponseCriticalHours: 8,
  slaWarningPct: 80,
  cooldownHours: 4,
  ignorePending: true,
  template: [
    "Olá, {tecnico}! Tudo bem?",
    "",
    "Passando para acompanhar o chamado #{id} – {titulo} ({categoria}), da equipe {equipe}.",
    "• Status: {status}",
    "• Em aberto há: {tempo_aberto}",
    "• Sem atualização há: {tempo_parado}",
    "• Atenção: {motivos}",
    "",
    "Consegue atualizar o chamado ou dar um retorno?",
    "{link}",
  ].join("\n"),
  batchTemplate: [
    "Olá, {tecnico}! Tudo bem?",
    "",
    "Seguem os chamados que precisam de atenção:",
    "{lista}",
    "",
    "Consegue atualizá-los ou dar um retorno?",
  ].join("\n"),
  batchItemTemplate:
    "• #{id} – {titulo} · {status} · aberto há {tempo_aberto} · parado há {tempo_parado} ({motivos}) {link}",
};

export interface ChargeReason {
  kind: "client" | "stale" | "first_response" | "sla";
  level: Exclude<ChargeLevel, "ok">;
  text: string;
}

export interface ChargeAssessment {
  level: ChargeLevel;
  reasons: ChargeReason[];
  /** Horas desde a abertura. */
  openHours: number;
  /** Horas desde a última atualização; null quando a origem não informa (ex.: CSV). */
  idleHours: number | null;
  /** Prazo (ISO): do SLA ou, se vencer antes, o do cliente prioritário. */
  dueAt: string;
  /** Cliente prioritário: horas até o prazo próprio (negativo = já passou). */
  urgent: { hoursLeft: number } | null;
}

const HOUR = 3_600_000;
const LEVEL_RANK: Record<ChargeLevel, number> = { ok: 0, attention: 1, critical: 2 };

/** "45min", "5h", "5h 30min", "3d 4h". */
export function formatElapsed(hours: number): string {
  const h = Math.max(0, hours);
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}min`;
  if (h < 48) {
    const whole = Math.floor(h);
    const min = Math.round((h - whole) * 60);
    return min && whole < 10 ? `${whole}h ${min}min` : `${Math.round(h)}h`;
  }
  const d = Math.floor(h / 24);
  const rest = Math.round(h - d * 24);
  return rest ? `${d}d ${rest}h` : `${d}d`;
}

const GLPI_STATUS: Record<number, string> = {
  1: "Novo",
  2: "Em atendimento (atribuído)",
  3: "Em atendimento (planejado)",
  4: "Pendente",
  5: "Solucionado",
  6: "Fechado",
};

export function ticketStatusLabel(t: Ticket): string {
  return (t.glpiStatus != null && GLPI_STATUS[t.glpiStatus]) || t.status;
}

export function isOpen(t: Ticket): boolean {
  return t.status !== "Solucionado";
}

/** Avalia um chamado em aberto. Chamados solucionados sempre retornam "ok". */
export function assessTicket(
  t: Ticket,
  cfg: ChargeConfig = DEFAULT_CHARGE_CONFIG,
  now: Date | number = Date.now(),
  priority: PriorityRule | null = null,
): ChargeAssessment {
  const nowMs = typeof now === "number" ? now : now.getTime();
  const opened = new Date(t.openedAt).getTime();
  const lastUpdate = t.updatedAt ? new Date(t.updatedAt).getTime() : NaN;
  const openHours = Math.max(0, (nowMs - opened) / HOUR);
  const idleHours = Number.isFinite(lastUpdate)
    ? Math.max(0, (nowMs - Math.max(opened, lastUpdate)) / HOUR)
    : null;
  const dueMs =
    t.dueAt && Number.isFinite(new Date(t.dueAt).getTime())
      ? new Date(t.dueAt).getTime()
      : opened + SLA_HOURS * HOUR;
  const urgentMs =
    priority && isOpen(t) && isPriorityClient(t, priority)
      ? Math.min(dueMs, opened + priority.resolveHours * HOUR)
      : null;
  const base = {
    openHours,
    idleHours,
    dueAt: new Date(urgentMs ?? dueMs).toISOString(),
    urgent: urgentMs == null ? null : { hoursLeft: (urgentMs - nowMs) / HOUR },
  };
  if (!isOpen(t)) return { level: "ok", reasons: [], ...base };

  const reasons: ChargeReason[] = [];
  const pending = t.glpiStatus === 4;
  if (base.urgent) {
    const left = base.urgent.hoursLeft;
    reasons.push({
      kind: "client",
      // aguardando o solicitante: segue urgente, mas a equipe não tem como agir agora
      level: cfg.ignorePending && pending ? "attention" : "critical",
      text:
        left < 0
          ? `prazo de urgência venceu há ${formatElapsed(-left)}`
          : `resolver em até ${formatElapsed(left)}`,
    });
  }
  if (idleHours != null && !(cfg.ignorePending && pending)) {
    if (idleHours >= cfg.staleCriticalHours)
      reasons.push({
        kind: "stale",
        level: "critical",
        text: `sem atualização há ${formatElapsed(idleHours)}`,
      });
    else if (idleHours >= cfg.staleAttentionHours)
      reasons.push({
        kind: "stale",
        level: "attention",
        text: `sem atualização há ${formatElapsed(idleHours)}`,
      });
  }
  if (t.awaitingFirstResponse) {
    if (openHours >= cfg.firstResponseCriticalHours)
      reasons.push({
        kind: "first_response",
        level: "critical",
        text: `sem primeira resposta há ${formatElapsed(openHours)}`,
      });
    else if (openHours >= cfg.firstResponseAttentionHours)
      reasons.push({
        kind: "first_response",
        level: "attention",
        text: `sem primeira resposta há ${formatElapsed(openHours)}`,
      });
  }
  if (nowMs > dueMs) {
    reasons.push({
      kind: "sla",
      level: "critical",
      text: `SLA estourado há ${formatElapsed((nowMs - dueMs) / HOUR)}`,
    });
  } else if (dueMs > opened) {
    const used = (nowMs - opened) / (dueMs - opened);
    if (used * 100 >= cfg.slaWarningPct)
      reasons.push({
        kind: "sla",
        level: "attention",
        text: `SLA vence em ${formatElapsed((dueMs - nowMs) / HOUR)}`,
      });
  }
  const level = reasons.reduce<ChargeLevel>(
    (acc, r) => (LEVEL_RANK[r.level] > LEVEL_RANK[acc] ? r.level : acc),
    "ok",
  );
  return { level, reasons, ...base };
}

export interface ChargeCandidate {
  ticket: Ticket;
  assessment: ChargeAssessment;
}

/** Primeiro o que ainda dá para cumprir no prazo (o mais apertado antes), depois o mais atrasado. */
const byDeadline = (a: number, b: number) => Number(a < 0) - Number(b < 0) || a - b;

/** Chamados que pedem cobrança: clientes prioritários primeiro, depois os mais críticos e parados. */
export function chargeCandidates(
  tickets: Ticket[],
  cfg: ChargeConfig = DEFAULT_CHARGE_CONFIG,
  now: Date | number = Date.now(),
  priority: PriorityRule | null = null,
): ChargeCandidate[] {
  return tickets
    .filter(isOpen)
    .map((ticket) => ({ ticket, assessment: assessTicket(ticket, cfg, now, priority) }))
    .filter((c) => c.assessment.level !== "ok")
    .sort(
      (a, b) =>
        Number(!!b.assessment.urgent) - Number(!!a.assessment.urgent) ||
        (a.assessment.urgent && b.assessment.urgent
          ? byDeadline(a.assessment.urgent.hoursLeft, b.assessment.urgent.hoursLeft)
          : 0) ||
        LEVEL_RANK[b.assessment.level] - LEVEL_RANK[a.assessment.level] ||
        (b.assessment.idleHours ?? b.assessment.openHours) -
          (a.assessment.idleHours ?? a.assessment.openHours),
    );
}

// ---------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------

export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

const fmtDue = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

export function ticketVars(
  c: ChargeCandidate | { ticket: Ticket; assessment: ChargeAssessment },
  ticketUrl: string | null,
): Record<string, string> {
  const { ticket: t, assessment: a } = c;
  return {
    id: String(t.id),
    titulo: t.title,
    categoria: t.category,
    cliente: t.client,
    tecnico: t.technician,
    equipe: t.team,
    status: ticketStatusLabel(t),
    tempo_aberto: formatElapsed(a.openHours),
    tempo_parado: a.idleHours == null ? "não informado" : formatElapsed(a.idleHours),
    motivos:
      a.reasons
        .map((r) => (r.kind === "client" ? `cliente prioritário (${t.client}), ${r.text}` : r.text))
        .join("; ") || "acompanhamento",
    prazo: fmtDue(a.dueAt),
    link: ticketUrl ?? "",
  };
}

/** Mensagem de cobrança de um chamado. */
export function chargeMessage(
  c: ChargeCandidate,
  cfg: ChargeConfig,
  ticketUrl: string | null,
): string {
  return tidy(fillTemplate(cfg.template, ticketVars(c, ticketUrl)));
}

/** Mensagem única para vários chamados (mesmo técnico ou equipe). */
export function batchChargeMessage(
  items: ChargeCandidate[],
  cfg: ChargeConfig,
  ticketUrl: (id: number) => string | null,
  recipient: string,
): string {
  // lote por equipe: cada linha identifica o técnico responsável
  const several = new Set(items.map((c) => c.ticket.technician)).size > 1;
  const itemTemplate =
    several && !cfg.batchItemTemplate.includes("{tecnico}")
      ? cfg.batchItemTemplate.replace("{titulo}", "{titulo} · {tecnico}")
      : cfg.batchItemTemplate;
  const lista = items
    .map((c) => fillTemplate(itemTemplate, ticketVars(c, ticketUrl(c.ticket.id))).trim())
    .join("\n");
  const teams = Array.from(new Set(items.map((c) => c.ticket.team))).join(", ");
  return tidy(
    fillTemplate(cfg.batchTemplate, {
      tecnico: recipient,
      equipe: teams,
      lista,
      quantidade: String(items.length),
    }),
  );
}

/** Remove espaços sobrando no fim das linhas (ex.: link vazio). */
function tidy(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Link mailto com assunto e corpo. */
export function mailtoLink(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------------------------------------------------------------------------
// Registro de cobranças (cooldown)
// ---------------------------------------------------------------------------

export interface ChargeRecord {
  ticketId: number;
  /** ISO da última cobrança. */
  at: string;
  by: string;
  channel: ChargeChannel;
  /** Cobranças nos últimos 30 dias. */
  count: number;
}

/** "webhook": cobranças antigas, de quando havia um canal só. */
export type ChargeChannel = "copy" | "email" | "slack" | "teams" | "webhook";

export const CHANNEL_LABELS: Record<ChargeChannel, string> = {
  copy: "texto copiado",
  email: "e-mail",
  slack: "Slack",
  teams: "Teams",
  webhook: "Teams/Slack",
};

/** "Última cobrança há 2h" e se ainda está no intervalo mínimo entre cobranças. */
export function chargeStatus(
  record: ChargeRecord | undefined,
  cfg: ChargeConfig,
  now: Date | number = Date.now(),
): { label: string; recent: boolean } | null {
  if (!record) return null;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const hours = (nowMs - new Date(record.at).getTime()) / HOUR;
  return {
    label: `Última cobrança há ${formatElapsed(hours)}`,
    recent: hours < cfg.cooldownHours,
  };
}
