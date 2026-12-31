import { describe, expect, it } from "vitest";
import { assessTicket, chargeCandidates, chargeMessage, DEFAULT_CHARGE_CONFIG } from "../charges";
import { clientRanking, priorityRule } from "../priority-clients";
import type { Ticket } from "../types";

const NOW = new Date("2026-12-10T12:00:00Z").getTime();
let id = 0;
const mk = (client: string, hoursAgo = 1, p: Partial<Ticket> = {}): Ticket => ({
  id: ++id,
  title: "Chamado",
  openedAt: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
  updatedAt: new Date(NOW).toISOString(),
  firstResponseMin: 5,
  solutionHours: null,
  status: "Em aberto",
  team: "Sistemas",
  technician: "Ana",
  category: "Rede",
  client,
  glpiStatus: 2,
  awaitingFirstResponse: false,
  ...p,
});
const many = (client: string, n: number) => Array.from({ length: n }, () => mk(client));
const seven = ["A", "B", "C", "D", "E", "F", "G"].flatMap((c, i) => many(`Hotel ${c}`, 10 - i));

describe("clientes prioritários", () => {
  it("automático: os 5 com mais chamados recentes, sem contar quem não é cliente", () => {
    const tickets = [
      ...seven,
      ...many("Sem cliente", 50),
      ...many("Root entity", 50),
      ...Array.from({ length: 50 }, () => mk("Antigo", 24 * 120)),
    ];
    expect(priorityRule(null, tickets, NOW)).toEqual({
      clients: ["Hotel A", "Hotel B", "Hotel C", "Hotel D", "Hotel E"],
      resolveHours: 4,
    });
  });

  it("cliente retirado não entra na escolha automática e o seguinte assume o lugar", () => {
    const rule = priorityRule({ ignore: ["hotel á"] }, seven, NOW);
    expect(rule?.clients).toEqual(["Hotel B", "Hotel C", "Hotel D", "Hotel E", "Hotel F"]);
    expect(assessTicket(mk("Hotel A"), undefined, NOW, rule).urgent).toBeNull();
  });

  it("final de e-mail guardado antes vale para o nome da empresa", () => {
    const names = [...many("Acme", 30), ...seven];
    const ranking = clientRanking(names, NOW, ["acme.com.br", "acme.ccom.br"]);
    expect(ranking[0].name).toBe("Hotel A");
  });
  it("poucos clientes: não marca todos os chamados como urgentes", () => {
    const few = [...many("PontesTur", 30), ...many("Hotel A", 2)];
    expect(clientRanking(few, NOW)).toHaveLength(2);
    expect(priorityRule(null, few, NOW)).toBeNull();
  });

  it("escolhidos à mão valem mesmo com poucos clientes; desligado não vale", () => {
    const cfg = { mode: "manual" as const, clients: ["hotel a", " "] };
    const rule = priorityRule(cfg, [], NOW);
    expect(rule?.clients).toEqual(["hotel a"]);
    expect(assessTicket(mk("Hotel Á"), undefined, NOW, rule).urgent).not.toBeNull();
    expect(priorityRule({ ...cfg, active: false }, [], NOW)).toBeNull();
  });

  it("chamado novo já nasce crítico, com o prazo próprio, e passa à frente dos outros", () => {
    const rule = { clients: ["Hotel A"], resolveHours: 4 };
    const novo = mk("Hotel A", 1);
    const vencido = mk("Hotel A", 5);
    const comum = mk("Hotel Z", 200);
    const list = chargeCandidates([comum, novo, vencido], undefined, NOW, rule);
    expect(list.map((c) => c.ticket.id)).toEqual([novo.id, vencido.id, comum.id]);
    expect(list[0].assessment).toMatchObject({ level: "critical", urgent: { hoursLeft: 3 } });
    expect(list[0].assessment.dueAt).toBe("2026-12-10T15:00:00.000Z");
    expect(list[1].assessment.reasons[0].text).toBe("prazo de urgência venceu há 1h");
    expect(chargeMessage(list[0], DEFAULT_CHARGE_CONFIG, null)).toContain(
      "cliente prioritário (Hotel A), resolver em até 3h",
    );
    // sem a regra, o mesmo chamado está em dia
    expect(assessTicket(novo, undefined, NOW).level).toBe("ok");
  });

  it("SLA do GLPI mais curto continua valendo; solucionado e pendente não são críticos", () => {
    const rule = { clients: ["Hotel A"], resolveHours: 4 };
    const dueAt = new Date(NOW + 3_600_000).toISOString();
    expect(assessTicket(mk("Hotel A", 1, { dueAt }), undefined, NOW, rule).dueAt).toBe(dueAt);
    const done = mk("Hotel A", 1, { status: "Solucionado", solutionHours: 1 });
    expect(assessTicket(done, undefined, NOW, rule)).toMatchObject({ level: "ok", urgent: null });
    expect(assessTicket(mk("Hotel A", 1, { glpiStatus: 4 }), undefined, NOW, rule).level).toBe(
      "attention",
    );
  });
});
