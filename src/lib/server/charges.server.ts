import type { ChargeChannel, ChargeRecord } from "../glpi/charges";
import { getDb, nowIso } from "./db.server";

/** Janela usada para "última cobrança" e contagem de cobranças por chamado. */
export const CHARGE_WINDOW_DAYS = 30;

export function recordCharges(
  actor: { id: string; label: string },
  channel: ChargeChannel,
  items: { ticketId: number; technician?: string | null; team?: string | null }[],
  at = nowIso(),
) {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO ticket_charges (ticket_id, created_at, actor_id, actor_label, channel, technician, team)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  db.exec("BEGIN");
  try {
    for (const it of items)
      stmt.run(
        it.ticketId,
        at,
        actor.id,
        actor.label,
        channel,
        it.technician?.slice(0, 200) ?? null,
        it.team?.slice(0, 200) ?? null,
      );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  // limpeza: mantém um ano de histórico
  db.prepare("DELETE FROM ticket_charges WHERE created_at < ?").run(
    new Date(Date.now() - 366 * 86_400_000).toISOString(),
  );
}

/** Última cobrança de cada chamado (e quantas houve) na janela recente. */
export function listRecentCharges(now = Date.now()): ChargeRecord[] {
  const since = new Date(now - CHARGE_WINDOW_DAYS * 86_400_000).toISOString();
  const rows = getDb()
    .prepare(
      `SELECT c.ticket_id, c.created_at, c.actor_label, c.channel, agg.n
         FROM ticket_charges c
         JOIN (SELECT ticket_id, MAX(id) AS last_id, COUNT(*) AS n
                 FROM ticket_charges WHERE created_at >= ? GROUP BY ticket_id) agg
           ON agg.last_id = c.id`,
    )
    .all(since) as {
    ticket_id: number;
    created_at: string;
    actor_label: string | null;
    channel: ChargeChannel;
    n: number;
  }[];
  return rows.map((r) => ({
    ticketId: Number(r.ticket_id),
    at: r.created_at,
    by: r.actor_label ?? "—",
    channel: r.channel,
    count: Number(r.n),
  }));
}

/** Cobranças feitas a um técnico, da mais recente para a mais antiga. */
export function listTechnicianCharges(technician: string, limit = 50) {
  const rows = getDb()
    .prepare(
      `SELECT ticket_id, created_at, actor_label, channel FROM ticket_charges
        WHERE technician = ? ORDER BY id DESC LIMIT ?`,
    )
    .all(technician, limit) as {
    ticket_id: number;
    created_at: string;
    actor_label: string | null;
    channel: ChargeChannel;
  }[];
  return rows.map((r) => ({
    ticketId: Number(r.ticket_id),
    at: r.created_at,
    by: r.actor_label ?? "—",
    channel: r.channel,
  }));
}
