import { describe, expect, it } from "vitest";
import { CHARGE_EXPORT_HEADER, chargeExportRows } from "../charge-export";
import { chargeCandidates, type ChargeRecord } from "../charges";
import type { Ticket } from "../types";

const ticket = (id: number): Ticket => ({
  id,
  title: "Impressora parada",
  openedAt: "2026-12-07T12:00:00Z",
  firstResponseMin: 10,
  solutionHours: null,
  status: "Em aberto",
  team: "Infraestrutura",
  technician: "Bruno Reis",
  category: "Hardware",
  client: "Matriz",
  updatedAt: "2026-12-08T12:00:00Z",
  glpiStatus: 2,
});

describe("CSV das cobranças", () => {
  it("leva nível, motivos, tempo parado e a última cobrança", () => {
    const items = chargeCandidates(
      [ticket(1), ticket(2)],
      undefined,
      new Date("2026-12-10T12:00:00Z"),
    );
    const last: ChargeRecord = {
      ticketId: 2,
      at: "2026-12-09T15:00:00Z",
      by: "Ana",
      channel: "email",
      count: 3,
    };
    const rows = chargeExportRows(items, new Map([[2, last]])).map((r) =>
      Object.fromEntries(CHARGE_EXPORT_HEADER.map((h, i) => [h, r[i]])),
    );
    expect(rows).toHaveLength(2);
    const [one, two] = [1, 2].map((id) => rows.find((r) => r["Número"] === id)!);
    expect(one).toMatchObject({
      Nível: "Crítico",
      "Aberto há (h)": 72,
      "Sem atualização há (h)": 48,
      "Última cobrança": "",
      "Cobranças em 30 dias": 0,
    });
    expect(one.Motivos).toMatch(/SLA/i);
    expect(two).toMatchObject({ "Cobrado por": "Ana", Canal: "e-mail", "Cobranças em 30 dias": 3 });
    expect(two["Última cobrança"]).toContain("09/12/2026");
  });
});
