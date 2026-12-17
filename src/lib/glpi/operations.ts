import { fmtDateTime, isLate, isSolved } from "./metrics";
import type { Ticket } from "./types";

/** Monta o link do chamado no GLPI. Aceita apenas HTTP/HTTPS; retorna null se inválido. */
export function glpiTicketUrl(baseUrl: string | null | undefined, id: number): string | null {
  if (!baseUrl) return null;
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // remove sufixos comuns (apirest.php, index.php, front/...) e barras finais
  let path = url.pathname
    .replace(/\/(apirest\.php|index\.php|front\/.*)$/i, "")
    .replace(/\/+$/, "");
  path = `${path}/front/ticket.form.php`;
  return `${url.origin}${path}?id=${encodeURIComponent(String(id))}`;
}

export function reopenLabel(t: Ticket): string {
  if (t.reopened === true) return "Sim";
  if (t.reopened === false) return "Não";
  return "Sem histórico";
}

export function ticketTimeLabel(t: Ticket, referenceDate: string): string {
  if (isSolved(t)) return `${(t.solutionHours as number).toFixed(1).replace(".", ",")} h (solução)`;
  const h = (new Date(referenceDate).getTime() - new Date(t.openedAt).getTime()) / 3_600_000;
  return `${Math.max(0, h).toFixed(1).replace(".", ",")} h (em aberto)`;
}

export const EXPORT_HEADER = [
  "Número",
  "Título",
  "Requerente",
  "Equipe",
  "Técnico",
  "Categoria",
  "Cliente",
  "Abertura",
  "Primeira resposta (min)",
  "Solução (h)",
  "Status",
  "SLA",
  "Reaberto",
];

export function exportRow(t: Ticket, referenceDate: string): (string | number | null)[] {
  return [
    t.id,
    t.title,
    t.requester ?? "",
    t.team,
    t.technician,
    t.category,
    t.client,
    fmtDateTime(t.openedAt),
    t.firstResponseMin,
    t.solutionHours,
    t.status,
    isLate(t, referenceDate) ? "Fora" : "Dentro",
    reopenLabel(t),
  ];
}

export function exportRows(tickets: Ticket[], referenceDate: string) {
  return tickets.map((t) => exportRow(t, referenceDate));
}

export function paginate<T>(list: T[], page: number, size = 25) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { items: list.slice((p - 1) * size, p * size), page: p, pages };
}
