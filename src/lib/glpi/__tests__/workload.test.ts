import { expect, it } from "vitest";
import { chargeCandidates } from "../charges";
import type { Ticket } from "../types";
import { workload } from "../workload";

const NOW = new Date("2026-12-10T12:00:00Z");
const t = (id: number, technician: string, hoursOpen: number, solved = false): Ticket => ({
  id,
  title: `Chamado ${id}`,
  openedAt: new Date(NOW.getTime() - hoursOpen * 3_600_000).toISOString(),
  firstResponseMin: 5,
  solutionHours: solved ? 1 : null,
  status: solved ? "Solucionado" : "Em aberto",
  team: technician === "Ana" ? "Sistemas" : "Infraestrutura",
  technician,
  category: "Rede",
  client: "Matriz",
});

it("carga conta só chamados em aberto, com críticos e atenção", () => {
  const list = [
    t(1, "Bruno", 100),
    t(2, "Bruno", 1),
    t(3, "Bruno", 21),
    t(4, "Ana", 2),
    t(5, "Ana", 9, true),
  ];
  const rows = workload(list, chargeCandidates(list, undefined, NOW), "technician");
  expect(rows.map((r) => [r.name, r.open, r.critical, r.attention])).toEqual([
    ["Bruno", 3, 1, 1],
    ["Ana", 1, 0, 0],
  ]);
  expect(rows[0].teams).toEqual(["Infraestrutura"]);
  expect(workload(list, [], "team").map((r) => r.name)).toEqual(["Infraestrutura", "Sistemas"]);
});
