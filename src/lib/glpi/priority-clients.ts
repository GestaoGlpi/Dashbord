import { companyName } from "./companies";
import type { Ticket } from "./types";

/**
 * Clientes prioritários (Top 5): chamado aberto por um deles é urgente desde a abertura,
 * com prazo próprio de solução. Não altera o SLA nem os indicadores.
 */

export const PRIORITY_CLIENTS_MAX = 5;
/** Período usado para escolher os clientes com mais chamados. */
export const RANKING_DAYS = 90;

export interface PriorityClientsConfig {
  active: boolean;
  /** auto: os 5 com mais chamados; manual: os escolhidos em `clients`. */
  mode: "auto" | "manual";
  clients: string[];
  /** Fora da escolha automática (ex.: a própria empresa, nos chamados internos). */
  ignore: string[];
  /** Prazo para solucionar, em horas corridas desde a abertura. */
  resolveHours: number;
}

export const DEFAULT_PRIORITY_CLIENTS: PriorityClientsConfig = {
  active: true,
  mode: "auto",
  clients: [],
  ignore: [],
  resolveHours: 4,
};

/** Regra pronta para uso: quem são os clientes e em quanto tempo resolver. */
export interface PriorityRule {
  clients: string[];
  resolveHours: number;
}

export interface ClientVolume {
  name: string;
  count: number;
}

const DAY = 86_400_000;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Escolhas guardadas como final de e-mail ("acme.com.br") valem para o nome exibido ("Acme"). */
const aliases = (c: string) => [norm(c), norm(companyName(c))];

/** Rótulos que não são um cliente de verdade (vazio e a entidade raiz do GLPI). */
const NOT_A_CLIENT = new Set(["", "sem cliente", "root entity", "entidade raiz"]);

/** Clientes com mais chamados abertos nos últimos 90 dias. */
export function clientRanking(
  tickets: Ticket[],
  now: number = Date.now(),
  ignore: string[] = [],
): ClientVolume[] {
  const out = new Set(ignore.flatMap(aliases));
  const since = now - RANKING_DAYS * DAY;
  const m = new Map<string, ClientVolume>();
  for (const t of tickets) {
    const key = norm(t.client ?? "");
    if (NOT_A_CLIENT.has(key) || out.has(key) || new Date(t.openedAt).getTime() < since) continue;
    const r = m.get(key);
    if (r) r.count++;
    else m.set(key, { name: t.client.trim(), count: 1 });
  }
  return Array.from(m.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"),
  );
}

/**
 * No modo automático é preciso ter mais de 5 clientes: com menos, todos os chamados
 * virariam urgentes e o destaque não serviria para nada.
 */
export const canRank = (ranking: ClientVolume[]) => ranking.length > PRIORITY_CLIENTS_MAX;

/** null quando desligado ou sem clientes definidos. */
export function priorityRule(
  saved: Partial<PriorityClientsConfig> | null | undefined,
  tickets: Ticket[],
  now: number = Date.now(),
): PriorityRule | null {
  const cfg = { ...DEFAULT_PRIORITY_CLIENTS, ...(saved ?? {}) };
  if (!cfg.active) return null;
  let clients: string[];
  if (cfg.mode === "manual") clients = cfg.clients.map((c) => c.trim()).filter(Boolean);
  else {
    const ranking = clientRanking(tickets, now, cfg.ignore);
    clients = canRank(ranking) ? ranking.map((r) => r.name) : [];
  }
  clients = clients.slice(0, PRIORITY_CLIENTS_MAX);
  return clients.length ? { clients, resolveHours: cfg.resolveHours } : null;
}

export const sameClient = (a: string, b: string) => norm(a) === norm(b);

export function isPriorityClient(t: Ticket, rule: PriorityRule | null | undefined): boolean {
  return !!rule && rule.clients.some((c) => aliases(c).includes(norm(t.client ?? "")));
}
