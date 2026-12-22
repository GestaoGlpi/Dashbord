import { describe, expect, it } from "vitest";
import {
  assessTicket,
  batchChargeMessage,
  chargeCandidates,
  chargeMessage,
  chargeStatus,
  DEFAULT_CHARGE_CONFIG as CFG,
  fillTemplate,
  formatElapsed,
  mailtoLink,
} from "../charges";
import type { Ticket } from "../types";

const NOW = new Date("2026-12-10T12:00:00Z");
const base: Ticket = {
  id: 100,
  title: "Impressora parada",
  openedAt: "2026-12-10T08:00:00Z",
  firstResponseMin: 10,
  solutionHours: null,
  status: "Em aberto",
  team: "Infraestrutura",
  technician: "Bruno Reis",
  category: "Hardware",
  client: "Matriz",
  updatedAt: "2026-12-10T11:00:00Z",
  glpiStatus: 2,
  awaitingFirstResponse: false,
};

describe("cobrança de chamados", () => {
  it("formata tempos", () => {
    expect(formatElapsed(0.5)).toBe("30min");
    expect(formatElapsed(5.5)).toBe("5h 30min");
    expect(formatElapsed(30)).toBe("30h");
    expect(formatElapsed(76)).toBe("3d 4h");
  });

  it("chamado recente e atualizado não precisa de cobrança", () => {
    expect(assessTicket(base, CFG, NOW).level).toBe("ok");
  });

  it("solucionado nunca é cobrado", () => {
    const t = {
      ...base,
      status: "Solucionado" as const,
      solutionHours: 100,
      openedAt: "2026-11-01T00:00:00Z",
    };
    expect(assessTicket(t, CFG, NOW).level).toBe("ok");
  });

  it("parado e com SLA estourado é crítico", () => {
    const t = { ...base, openedAt: "2026-12-05T12:00:00Z", updatedAt: "2026-12-06T12:00:00Z" };
    const a = assessTicket(t, CFG, NOW);
    expect(a.level).toBe("critical");
    expect(a.reasons.map((r) => r.text)).toEqual(["sem atualização há 4d", "SLA estourado há 4d"]);
  });

  it("SLA perto de vencer e sem primeira resposta é atenção", () => {
    const t = {
      ...base,
      openedAt: "2026-12-09T16:00:00Z",
      updatedAt: "2026-12-10T10:00:00Z",
      awaitingFirstResponse: true,
      dueAt: "2026-12-10T14:00:00Z",
    };
    const a = assessTicket(t, CFG, NOW);
    expect(a.reasons.map((r) => [r.kind, r.level])).toEqual([
      ["first_response", "critical"],
      ["sla", "attention"],
    ]);
    expect(a.level).toBe("critical");
  });

  it("pendente não conta como parado quando configurado", () => {
    const t = {
      ...base,
      glpiStatus: 4,
      openedAt: "2026-11-30T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      dueAt: "2027-01-01T00:00:00Z",
    };
    expect(assessTicket(t, CFG, NOW).level).toBe("ok");
    expect(assessTicket(t, { ...CFG, ignorePending: false }, NOW).level).toBe("critical");
  });

  it("sem data de atualização (CSV) não afirma que está parado", () => {
    const t = { ...base, updatedAt: null, openedAt: "2026-12-05T12:00:00Z" };
    const a = assessTicket(t, CFG, NOW);
    expect(a.idleHours).toBeNull();
    expect(a.reasons.map((r) => r.kind)).toEqual(["sla"]);
    expect(chargeMessage({ ticket: t, assessment: a }, CFG, null)).toContain(
      "Sem atualização há: não informado",
    );
  });

  it("ordena candidatos do mais crítico ao menos", () => {
    const a = {
      ...base,
      id: 1,
      openedAt: "2026-12-09T13:00:00Z",
      updatedAt: "2026-12-09T13:00:00Z",
    };
    const b = {
      ...base,
      id: 2,
      openedAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
    };
    expect(chargeCandidates([base, a, b], CFG, NOW).map((c) => c.ticket.id)).toEqual([2, 1]);
  });

  it("monta a mensagem com os dados do chamado", () => {
    const t = { ...base, openedAt: "2026-12-05T12:00:00Z", updatedAt: "2026-12-06T12:00:00Z" };
    const [c] = chargeCandidates([t], CFG, NOW);
    const msg = chargeMessage(c, CFG, "https://glpi/x?id=100");
    expect(msg).toContain("Olá, Bruno Reis!");
    expect(msg).toContain("#100 – Impressora parada (Hardware), da equipe Infraestrutura");
    expect(msg).toContain("• Status: Em atendimento (atribuído)");
    expect(msg).toContain("• Em aberto há: 5d");
    expect(msg).toContain("https://glpi/x?id=100");
    expect(chargeMessage(c, CFG, null).endsWith("dar um retorno?")).toBe(true);
    const batch = batchChargeMessage([c, c], CFG, () => null, "Bruno Reis");
    expect(batch.split("\n").filter((l) => l.startsWith("• #100"))).toHaveLength(2);
  });

  it("lote por equipe identifica o técnico de cada chamado", () => {
    const old = { openedAt: "2026-12-05T12:00:00Z", updatedAt: "2026-12-06T12:00:00Z" };
    const list = chargeCandidates(
      [
        { ...base, ...old, id: 1 },
        { ...base, ...old, id: 2, technician: "Ana Souza" },
      ],
      CFG,
      NOW,
    );
    const msg = batchChargeMessage(list, CFG, () => null, "equipe Infraestrutura");
    expect(msg).toContain("Olá, equipe Infraestrutura!");
    expect(msg).toContain("#1 – Impressora parada · Bruno Reis");
    expect(msg).toContain("#2 – Impressora parada · Ana Souza");
  });

  it("variáveis desconhecidas ficam como estão", () => {
    expect(fillTemplate("{id} {xyz}", { id: "1" })).toBe("1 {xyz}");
  });

  it("mailto codifica assunto e corpo", () => {
    expect(mailtoLink("a@b.com", "Cobrança #1", "linha 1\nlinha 2")).toBe(
      "mailto:a%40b.com?subject=Cobran%C3%A7a%20%231&body=linha%201%0Alinha%202",
    );
  });

  it("aponta cobrança recente (cooldown)", () => {
    const rec = {
      ticketId: 1,
      at: "2026-12-10T10:00:00Z",
      by: "Ana",
      channel: "copy" as const,
      count: 1,
    };
    expect(chargeStatus(rec, CFG, NOW)).toEqual({ label: "Última cobrança há 2h", recent: true });
    expect(chargeStatus(rec, { ...CFG, cooldownHours: 1 }, NOW)?.recent).toBe(false);
    expect(chargeStatus(undefined, CFG, NOW)).toBeNull();
  });
});
