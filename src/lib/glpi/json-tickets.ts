import { DEFAULT_FIRST_RESPONSE_MIN } from "./csv";
import { SLA_HOURS } from "./metrics";
import { toNumber, type JsonCell } from "./json-source";
import { extraColumnName } from "./local-table";
import { priorityLabel, typeLabel } from "./ticket-fields";
import { parseEvents, parseHops, pendingHours, wasReopened } from "./ticket-history";
import type { HistoryTicket, Ticket } from "./types";

/**
 * Lista de chamados a partir de uma fonte JSON com uma linha por chamado (ex.: PowerDash).
 * As colunas conhecidas preenchem o chamado; as demais ficam disponíveis nas consultas.
 */
const ALIASES = {
  id: ["numero", "id", "chamado_id", "ticket_id", "chamado", "ticket"],
  title: ["titulo", "nome", "assunto", "title", "name"],
  openedAt: ["abertura", "data_abertura", "data", "aberto_em", "date"],
  solvedAt: ["solucao", "data_solucao", "solvedate", "solucionado_em"],
  updatedAt: ["atualizacao", "ultima_atualizacao", "date_mod"],
  dueAt: ["prazo_sla", "prazo", "time_to_resolve"],
  status: ["status", "situacao"],
  team: ["equipe", "equipa", "grupo", "team"],
  technician: ["tecnico", "technician", "responsavel"],
  category: ["categoria", "category"],
  client: ["cliente", "entidade", "client"],
  requester: ["requerente", "solicitante", "requester"],
  priority: ["prioridade", "priority"],
  type: ["tipo", "type"],
  location: ["localizacao", "location", "local"],
  firstResponseSec: [
    "segundos_primeira_resposta",
    "seg_primeira_resposta",
    "seg_resp_media",
    "takeintoaccount_delay_stat",
  ],
  reopenings: ["reaberturas", "reaberto"],
  firstReplyAt: ["primeira_resposta"],
  replies: ["interacoes"],
  linked: ["vinculado"],
  statusLog: ["historico_status"],
  teamLog: ["historico_equipes"],
  techLog: ["historico_tecnicos"],
} as const;
type Field = keyof typeof ALIASES;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** Data do GLPI no fuso informado (padrão Brasília). */
function parseDate(v: unknown, offset: string): Date | null {
  const m = String(v ?? "")
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::(\d{2}))?)?/);
  if (!m || m[1].startsWith("0000")) return null;
  const d = new Date(`${m[1]}T${m[2] ?? "00:00"}:${m[3] ?? "00"}${offset}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface JsonTicketsResult {
  tickets: Ticket[];
  /** Linhas sem número ou sem data de abertura. */
  skipped: number;
  /** Campo → coluna da fonte. */
  mapping: Partial<Record<Field, string>>;
  extras: string[];
}

const MAX_EXTRAS = 40;

const words = (s: string) => norm(s).split("_").sort().join(" ");

/** O histórico grava "Souza Ana"; os chamados, "Ana Souza". Usa sempre o nome dos chamados. */
function nameHops(tickets: Iterable<Ticket>) {
  const list = Array.from(tickets);
  const names = new Map(list.map((t) => [words(t.technician), t.technician]));
  for (const t of list)
    for (const h of t.hops ?? [])
      if (h.kind === "Técnico") {
        h.from = names.get(words(h.from)) ?? h.from;
        h.to = names.get(words(h.to)) ?? h.to;
      }
}

/** Campo do GLPI que o painel trata como cliente. */
export type ClientField = "client" | "location" | "requester";

export function ticketsFromTable(
  table: { columns: string[]; rows: Record<string, JsonCell>[] },
  options: { offset?: string; clientField?: ClientField; now?: Date } = {},
): JsonTicketsResult {
  const { offset = "-03:00", clientField = "client", now = new Date() } = options;
  const mapping: Partial<Record<Field, string>> = {};
  for (const [field, names] of Object.entries(ALIASES) as [Field, readonly string[]][]) {
    for (const n of names) {
      const col = table.columns.find((c) => norm(c) === n && !Object.values(mapping).includes(c));
      if (col) {
        mapping[field] = col;
        break;
      }
    }
  }
  if (!mapping.id || !mapping.openedAt)
    throw new Error(
      "A fonte precisa ter uma linha por chamado, com as colunas “numero” e “abertura”.",
    );
  const used = new Set(Object.values(mapping));
  const extraCols = table.columns.filter((c) => !used.has(c)).slice(0, MAX_EXTRAS);
  const extraNames = new Map(extraCols.map((c) => [c, extraColumnName(c)]));

  const byId = new Map<number, HistoryTicket>();
  let skipped = 0;
  for (const r of table.rows) {
    const raw = (f: Field) => (mapping[f] ? r[mapping[f]!] : null);
    const text = (f: Field) => String(raw(f) ?? "").trim();
    const id = toNumber(raw("id"));
    const opened = parseDate(raw("openedAt"), offset);
    if (id == null || !opened) {
      skipped++;
      continue;
    }
    const statusNum = toNumber(raw("status"));
    const solved = parseDate(raw("solvedAt"), offset);
    const closed =
      statusNum != null
        ? statusNum === 5 || statusNum === 6
        : !text("status") || /soluc|fecha|resolv/i.test(text("status"));
    const isSolved = !!solved && closed;
    const sec = mapping.firstResponseSec ? toNumber(raw("firstResponseSec")) : null;
    const due = parseDate(raw("dueAt"), offset);
    // o histórico para na solução; em aberto, conta até agora
    const end = isSolved ? solved!.getTime() : now.getTime();
    const statusLog = parseEvents(raw("statusLog"), offset);
    const pending = mapping.statusLog
      ? pendingHours(statusLog, end, due?.getTime() ?? opened.getTime() + SLA_HOURS * 3_600_000)
      : null;
    const hops =
      mapping.teamLog || mapping.techLog
        ? [
            ...parseHops("Equipe", parseEvents(raw("teamLog"), offset), end),
            ...parseHops("Técnico", parseEvents(raw("techLog"), offset), end),
          ]
        : null;
    const reopen = mapping.reopenings ? toNumber(raw("reopenings")) : null;
    byId.set(id, {
      id,
      title: text("title") || "Chamado",
      openedAt: opened.toISOString(),
      firstResponseMin:
        sec != null && sec > 0 ? Math.round((sec / 60) * 10) / 10 : DEFAULT_FIRST_RESPONSE_MIN,
      solutionHours: isSolved
        ? Math.max(0, Math.round(((solved!.getTime() - opened.getTime()) / 3_600_000) * 100) / 100)
        : null,
      status: isSolved ? "Solucionado" : "Em aberto",
      team: text("team") || "Sem equipe",
      technician: text("technician") || "Não atribuído",
      category: text("category") || "Sem categoria",
      client: text(clientField) || "Sem cliente",
      requester: text("requester") || null,
      priority: priorityLabel(raw("priority")),
      type: typeLabel(raw("type")),
      location: text("location") || null,
      reopened:
        reopen == null && !mapping.statusLog ? null : (reopen ?? 0) > 0 || wasReopened(statusLog),
      updatedAt: parseDate(raw("updatedAt"), offset)?.toISOString() ?? null,
      dueAt: due?.toISOString() ?? null,
      pendingHours: pending?.total ?? null,
      pendingLateHours: pending?.late ?? null,
      pendingWeekdayHours: pending?.weekdays ?? null,
      firstReplyAt: parseDate(raw("firstReplyAt"), offset)?.toISOString() ?? null,
      replies: mapping.replies ? (toNumber(raw("replies")) ?? 0) : null,
      hops,
      linked: (toNumber(raw("linked")) ?? 0) > 0,
      glpiStatus: statusNum,
      awaitingFirstResponse: sec == null ? null : !isSolved && !(sec > 0),
      ...(extraCols.length && {
        extra: Object.fromEntries(extraCols.map((c) => [extraNames.get(c)!, r[c] ?? null])),
      }),
    });
  }
  nameHops(byId.values());
  return {
    tickets: Array.from(byId.values()).sort((a, b) => a.openedAt.localeCompare(b.openedAt)),
    skipped,
    mapping,
    extras: Array.from(extraNames.values()),
  };
}
