import { describe, expect, it } from "vitest";
import { evaluateAlert, newAlertRule, newPriorityAlertRule } from "../alerts";
import type { Ticket } from "../types";

const now = new Date("2026-12-18T12:00:00Z");
const mk = (id: number, hoursAgo: number, p: Partial<Ticket> = {}): Ticket => ({
  id,
  title: `Chamado ${id}`,
  openedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(),
  firstResponseMin: 10,
  solutionHours: null,
  status: "Em aberto",
  team: "Sistemas",
  technician: "Ana",
  category: "Rede",
  client: "Hotel Sol",
  ...p,
});
const list = [
  mk(1, 30),
  mk(2, 5),
  mk(3, 60, { team: "Infra" }),
  mk(4, 40, { status: "Solucionado", solutionHours: 2 }),
];

describe("alertas", () => {
  it("cliente prioritário avisa uma vez, com o cliente e o prazo", () => {
    const rule = newPriorityAlertRule();
    const vip = { clients: ["Hotel Lua"], resolveHours: 4 };
    const tickets = [...list, mk(9, 0.1, { client: "HOTEL  LUA" })];
    const r = evaluateAlert(rule, tickets, now, new Map(), "https://glpi.x", vip);
    expect(r?.keys).toEqual(["9"]);
    expect(r?.title).toContain("URGENTE");
    expect(r?.text).toContain("HOTEL  LUA");
    expect(r?.text).toContain("4 h");
    expect(evaluateAlert(rule, tickets, now, new Map([["9", ""]]), "", vip)).toBeNull();
    expect(evaluateAlert(rule, tickets, now, new Map(), "", null)).toBeNull();
  });

  it("SLA estourado avisa só chamados novos", () => {
    const rule = newAlertRule();
    const r = evaluateAlert(rule, list, now, new Map(), "https://glpi.x");
    expect(r?.keys).toEqual(["3", "1"]);
    expect(r?.text).toContain("https://glpi.x/front/ticket.form.php?id=3");
    expect(
      evaluateAlert(
        rule,
        list,
        now,
        new Map([
          ["1", ""],
          ["3", ""],
        ]),
      ),
    ).toBeNull();
  });
  it("filtro por equipe e chamados antigos", () => {
    const r = evaluateAlert(
      { ...newAlertRule(), kind: "aging", threshold: 24, team: "Sistemas" },
      list,
      now,
      new Map(),
    );
    expect(r?.keys).toEqual(["1"]);
  });
  it("fila acima do limite respeita o intervalo", () => {
    const rule = { ...newAlertRule(), kind: "open_queue" as const, threshold: 2, cooldownMin: 60 };
    expect(evaluateAlert(rule, list, now, new Map())?.count).toBe(3);
    expect(evaluateAlert(rule, list, now, new Map([["queue", "2026-12-18T11:30:00Z"]]))).toBeNull();
    expect(
      evaluateAlert(rule, list, now, new Map([["queue", "2026-12-18T10:30:00Z"]])),
    ).not.toBeNull();
    expect(evaluateAlert({ ...rule, threshold: 3 }, list, now, new Map())).toBeNull();
  });
  it("regra inativa não dispara", () => {
    expect(evaluateAlert({ ...newAlertRule(), active: false }, list, now, new Map())).toBeNull();
  });
});
