import { isOpen, type ChargeCandidate } from "./charges";
import type { Ticket } from "./types";

export interface WorkloadRow {
  name: string;
  /** Equipes dos chamados (ao agrupar por técnico). */
  teams: string[];
  tickets: Ticket[];
  open: number;
  critical: number;
  attention: number;
}

/** Chamados em aberto por técnico ou equipe, de quem tem mais para quem tem menos. */
export function workload(
  tickets: Ticket[],
  candidates: ChargeCandidate[],
  by: "technician" | "team",
): WorkloadRow[] {
  const level = new Map(candidates.map((c) => [c.ticket.id, c.assessment.level]));
  const rows = new Map<string, WorkloadRow>();
  for (const t of tickets) {
    if (!isOpen(t)) continue;
    const name = t[by];
    const r = rows.get(name) ?? {
      name,
      teams: [],
      tickets: [],
      open: 0,
      critical: 0,
      attention: 0,
    };
    r.tickets.push(t);
    r.open++;
    if (!r.teams.includes(t.team)) r.teams.push(t.team);
    const l = level.get(t.id);
    if (l === "critical") r.critical++;
    else if (l === "attention") r.attention++;
    rows.set(name, r);
  }
  return Array.from(rows.values()).sort(
    (a, b) => b.open - a.open || b.critical - a.critical || a.name.localeCompare(b.name, "pt-BR"),
  );
}
