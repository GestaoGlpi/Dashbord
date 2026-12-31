import {
  CHANNEL_LABELS,
  ticketStatusLabel,
  type ChargeCandidate,
  type ChargeRecord,
} from "./charges";
import { fmtDateTime } from "./metrics";

export const CHARGE_EXPORT_HEADER = [
  "Número",
  "Título",
  "Cliente",
  "Equipe",
  "Técnico",
  "Categoria",
  "Situação no GLPI",
  "Nível",
  "Motivos",
  "Abertura",
  "Aberto há (h)",
  "Sem atualização há (h)",
  "Prazo",
  "Última cobrança",
  "Cobrado por",
  "Canal",
  "Cobranças em 30 dias",
];

const oneDecimal = (h: number | null) => (h == null ? "" : Math.round(h * 10) / 10);

/** Lista de cobrança com o porquê de cada chamado estar nela e a última cobrança feita. */
export function chargeExportRows(
  items: ChargeCandidate[],
  byTicket: Map<number, ChargeRecord>,
): (string | number)[][] {
  return items.map(({ ticket: t, assessment: a }) => {
    const last = byTicket.get(t.id);
    return [
      t.id,
      t.title,
      t.client,
      t.team,
      t.technician,
      t.category,
      ticketStatusLabel(t),
      a.urgent ? "Urgente" : a.level === "critical" ? "Crítico" : "Atenção",
      a.reasons.map((r) => r.text).join(" | "),
      fmtDateTime(t.openedAt),
      oneDecimal(a.openHours),
      oneDecimal(a.idleHours),
      fmtDateTime(a.dueAt),
      last ? fmtDateTime(last.at) : "",
      last?.by ?? "",
      last ? CHANNEL_LABELS[last.channel] : "",
      last?.count ?? 0,
    ];
  });
}
