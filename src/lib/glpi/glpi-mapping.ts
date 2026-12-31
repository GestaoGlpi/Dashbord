import { priorityLabel, typeLabel } from "./ticket-fields";
import { DEFAULT_FIRST_RESPONSE_MIN } from "./csv";
import type { ApiExtra } from "./api-history";
import type { Ticket } from "./types";

/** Conversão de chamados do GLPI (API REST e banco) para o modelo comum. */

/** Nome usado quando o chamado não tem técnico. */
export const UNASSIGNED = "Não atribuído";

// Campos da busca de Ticket no GLPI
export const F = {
  name: 1,
  id: 2,
  priority: 3,
  requester: 4,
  technician: 5,
  category: 7,
  group: 8,
  status: 12,
  type: 14,
  openedAt: 15,
  solvedAt: 17,
  dueAt: 18,
  modifiedAt: 19,
  requesterEmail: 34,
  entity: 80,
  location: 83,
  solutionStatus: 38,
  takeIntoAccountDelay: 150,
} as const;

const first = (v: unknown): string => {
  if (Array.isArray(v)) return first(v[0]);
  if (v == null) return "";
  return String(v)
    .split("$#$")[0]
    .replace(/<[^>]*>/g, "")
    .trim();
};

const lastSegment = (v: string) => v.split(" > ").pop()!.trim();

/** Datas do GLPI ("YYYY-MM-DD HH:MM:SS") interpretadas no horário de Brasília. */
function glpiDate(v: unknown): Date | null {
  const s = first(v);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2].length === 5 ? m[2] + ":00" : m[2]}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A API devolve usuários como número: troca pelo nome quando a lista foi carregada. */
function personName(v: unknown, names: Map<number, string> | undefined): string {
  const s = first(v);
  if (!/^\d+$/.test(s)) return s;
  return s === "0" ? "" : names?.get(Number(s)) || `Usuário ${s}`;
}

/** Técnico que aparece no painel e a equipe dele, no lugar do grupo do chamado. */
export interface RosterEntry {
  name: string;
  team: string;
}

/** Compara nomes sem diferenciar acentos, maiúsculas e espaços repetidos. */
export const personKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Equipe de cada técnico da lista; null = sem lista, todos aparecem. */
export const rosterTeams = (roster: RosterEntry[] | undefined): Map<string, string> | null =>
  roster?.length ? new Map(roster.map((r) => [personKey(r.name), r.team])) : null;

/** Lista digitada, uma linha por técnico: "Nome completo = Equipe". */
export function parseRoster(text: string): RosterEntry[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, team, ...rest] = line.split("=").map((x) => x.trim());
      if (!name || !team || rest.length)
        throw new Error(`Técnicos e equipes: escreva "Nome = Equipe" na linha "${line}".`);
      return { name, team };
    });
}
export const formatRoster = (roster: RosterEntry[]) =>
  roster.map((r) => `${r.name} = ${r.team}`).join("\n");

/** O que o painel trata como cliente na carga pela API. */
export type ApiClientField = "client" | "requester" | "company";

/** Provedores usados por qualquer pessoa: não identificam a empresa. */
const PUBLIC_MAIL =
  /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|me|uol|bol|terra|ig)\.com(\.br)?$/;

/** Empresa pelo final do e-mail ("ana@acme.com.br" → "acme.com.br"). */
export function companyOf(email: string): string {
  const e = email.trim().toLowerCase();
  const domain = e.split("@")[1] ?? "";
  return PUBLIC_MAIL.test(domain) ? e : domain;
}

const numbers = (v: unknown) =>
  (Array.isArray(v) ? v : [v])
    .flatMap((x) => String(x ?? "").split("$#$"))
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

/** Técnicos atribuídos (números) e se alguma solução foi recusada (status 4). */
export function rowExtra(row: Record<string, unknown>): ApiExtra {
  return {
    technicians: numbers(row[F.technician]),
    refused: numbers(row[F.solutionStatus]).includes(4),
  };
}

export function mapGlpiRow(
  row: Record<string, unknown>,
  opts: {
    names?: Map<number, string>;
    /** E-mail de cada usuário, para achar a empresa. */
    emails?: Map<number, string>;
    useGlpiSla?: boolean;
    clientField?: ApiClientField;
    /** Equipe de cada técnico (rosterTeams). */
    teams?: Map<string, string> | null;
  } = {},
): Ticket | null {
  const opened = glpiDate(row[F.openedAt]);
  const id = Number(first(row[F.id]));
  if (!opened || !Number.isFinite(id)) return null;
  const statusCode = Number(first(row[F.status]));
  const solvedAt = glpiDate(row[F.solvedAt]);
  const solved = (statusCode === 5 || statusCode === 6) && !!solvedAt;
  const delaySec = Number(first(row[F.takeIntoAccountDelay]));
  const entity = first(row[F.entity]);
  // quem abre por e-mail pode não ter conta no GLPI: vale o endereço
  const mail = first(row[F.requesterEmail]);
  const requester = personName(row[F.requester], opts.names) || mail || null;
  const client = {
    client: lastSegment(entity),
    requester,
    company: companyOf(opts.emails?.get(Number(first(row[F.requester]))) || mail),
  }[opts.clientField ?? "client"];
  // com mais de um técnico, vale o primeiro que está na lista
  const assigned = personName(row[F.technician], opts.names);
  const technician =
    (opts.teams &&
      numbers(row[F.technician])
        .map((n) => personName(n, opts.names))
        .find((n) => opts.teams!.has(personKey(n)))) ||
    assigned;
  return {
    id,
    title: first(row[F.name]) || "Chamado",
    openedAt: opened.toISOString(),
    // valor de substituição quando o tempo retornado não é positivo
    firstResponseMin:
      delaySec > 0 ? Math.round((delaySec / 60) * 10) / 10 : DEFAULT_FIRST_RESPONSE_MIN,
    solutionHours: solved
      ? Math.max(0, Math.round(((solvedAt!.getTime() - opened.getTime()) / 3_600_000) * 100) / 100)
      : null,
    status: solved ? "Solucionado" : "Em aberto",
    team:
      opts.teams?.get(personKey(technician)) || lastSegment(first(row[F.group])) || "Sem equipe",
    technician: technician || UNASSIGNED,
    category: lastSegment(first(row[F.category])) || "Sem categoria",
    client: client || "Sem cliente",
    requester,
    priority: priorityLabel(first(row[F.priority])),
    type: typeLabel(first(row[F.type])),
    location: lastSegment(first(row[F.location])) || null,
    dueAt: opts.useGlpiSla === false ? null : (glpiDate(row[F.dueAt])?.toISOString() ?? null),
    // preenchido depois, com o histórico do chamado
    reopened: null,
    updatedAt: glpiDate(row[F.modifiedAt])?.toISOString() ?? null,
    glpiStatus: Number.isFinite(statusCode) ? statusCode : null,
    awaitingFirstResponse: solved ? false : !(delaySec > 0),
  };
}

// ---------------------------------------------------------------------------
// Banco do GLPI (SQL direto)
// ---------------------------------------------------------------------------

/** Linha devolvida por GLPI_TICKETS_SQL. */
export interface GlpiSqlRow {
  id: number | string;
  name: string | null;
  date: string | null;
  solvedate: string | null;
  date_mod: string | null;
  status: number | string;
  takeintoaccount_delay_stat: number | string | null;
  time_to_resolve: string | null;
  team: string | null;
  technician: string | null;
  category: string | null;
  client: string | null;
  requester: string | null;
  priority?: number | string | null;
  type?: number | string | null;
  location?: string | null;
  refused_solutions: number | string | null;
  solutions: number | string | null;
}

/**
 * Consulta de chamados para as métricas automáticas (GLPI 9.5/10).
 * - equipe: grupo atribuído (glpi_groups_tickets.type = 2)
 * - técnico: usuário atribuído (glpi_tickets_users.type = 2)
 * - requerente: usuário requerente (type = 1)
 * - reabertura: solução recusada (glpi_itilsolutions.status = 4) ou mais de uma solução
 * - prazo do SLA: glpi_tickets.time_to_resolve
 * Parâmetros: [desde (date), desde_mod (date_mod), ultimo_id, limite]
 */
export const GLPI_TICKETS_SQL = `
SELECT t.id, t.name, t.date, t.solvedate, t.date_mod, t.status,
       t.takeintoaccount_delay_stat, t.time_to_resolve, t.priority, t.type,
       l.name AS location,
       (SELECT g.name FROM glpi_groups_tickets gt JOIN glpi_groups g ON g.id = gt.groups_id
         WHERE gt.tickets_id = t.id AND gt.type = 2 ORDER BY gt.id LIMIT 1) AS team,
       (SELECT TRIM(CONCAT(COALESCE(u.firstname, ''), ' ', COALESCE(u.realname, ''))) FROM glpi_tickets_users tu
          JOIN glpi_users u ON u.id = tu.users_id
         WHERE tu.tickets_id = t.id AND tu.type = 2 ORDER BY tu.id LIMIT 1) AS technician,
       c.name AS category,
       e.name AS client,
       (SELECT TRIM(CONCAT(COALESCE(u.firstname, ''), ' ', COALESCE(u.realname, ''))) FROM glpi_tickets_users tu
          JOIN glpi_users u ON u.id = tu.users_id
         WHERE tu.tickets_id = t.id AND tu.type = 1 ORDER BY tu.id LIMIT 1) AS requester,
       (SELECT COUNT(*) FROM glpi_itilsolutions s WHERE s.itemtype = 'Ticket' AND s.items_id = t.id AND s.status = 4) AS refused_solutions,
       (SELECT COUNT(*) FROM glpi_itilsolutions s WHERE s.itemtype = 'Ticket' AND s.items_id = t.id) AS solutions
  FROM glpi_tickets t
  LEFT JOIN glpi_itilcategories c ON c.id = t.itilcategories_id
  LEFT JOIN glpi_entities e ON e.id = t.entities_id
  LEFT JOIN glpi_locations l ON l.id = t.locations_id
 WHERE t.is_deleted = 0 AND t.date >= ? AND t.date_mod >= ? AND t.id > ?
 ORDER BY t.id
 LIMIT ?`;

/** Datas do banco ("AAAA-MM-DD HH:MM:SS") no fuso do servidor do GLPI. */
function dbDate(v: string | null, offset: string): Date | null {
  if (!v || v.startsWith("0000")) return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}${offset}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * @param offset fuso do banco do GLPI (padrão Brasília, "-03:00")
 * @param useGlpiSla usa time_to_resolve como prazo do SLA
 */
export function mapSqlRow(r: GlpiSqlRow, offset = "-03:00", useGlpiSla = true): Ticket | null {
  const opened = dbDate(r.date, offset);
  const id = Number(r.id);
  if (!opened || !Number.isFinite(id)) return null;
  const status = Number(r.status);
  const solvedAt = dbDate(r.solvedate, offset);
  const solved = (status === 5 || status === 6) && !!solvedAt;
  const delay = Number(r.takeintoaccount_delay_stat ?? 0);
  const due = useGlpiSla ? dbDate(r.time_to_resolve, offset) : null;
  const refused = Number(r.refused_solutions ?? 0);
  const solutions = Number(r.solutions ?? 0);
  return {
    id,
    title: r.name?.trim() || "Chamado",
    openedAt: opened.toISOString(),
    firstResponseMin: delay > 0 ? Math.round((delay / 60) * 10) / 10 : DEFAULT_FIRST_RESPONSE_MIN,
    solutionHours: solved
      ? Math.max(0, Math.round(((solvedAt!.getTime() - opened.getTime()) / 3_600_000) * 100) / 100)
      : null,
    status: solved ? "Solucionado" : "Em aberto",
    team: r.team?.trim() || "Sem equipe",
    technician: r.technician?.trim() || "Não atribuído",
    category: r.category?.trim() || "Sem categoria",
    client: r.client?.trim() || "Sem cliente",
    requester: r.requester?.trim() || null,
    priority: priorityLabel(r.priority),
    type: typeLabel(r.type),
    location: r.location?.trim() || null,
    reopened: refused > 0 || solutions > 1,
    updatedAt: dbDate(r.date_mod, offset)?.toISOString() ?? null,
    dueAt: due?.toISOString() ?? null,
    glpiStatus: Number.isFinite(status) ? status : null,
    awaitingFirstResponse: solved ? false : !(delay > 0),
  };
}
