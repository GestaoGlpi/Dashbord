import { describe, expect, it } from "vitest";
import { ticketsFromTable } from "../json-tickets";
import { filterTable } from "../json-source";

const row = {
  numero: 10,
  titulo: "VPN",
  abertura: "2026-11-03 10:00:00",
  solucao: "2026-11-03 13:30:00",
  atualizacao: "2026-11-04 08:00:00",
  status: 6,
  prioridade: 4,
  tipo: 1,
  prazo_sla: "2026-11-03 12:00:00",
  segundos_primeira_resposta: 600,
  equipe: "Sistemas",
  tecnico: "Ana",
  reaberturas: 1,
  "Centro de Custo": "TI",
};
const table = (rows: Record<string, any>[]) => ({ columns: Object.keys(rows[0]), rows });

describe("chamados a partir de uma fonte JSON", () => {
  it("preenche os campos conhecidos e guarda os demais", () => {
    const { tickets, extras, mapping } = ticketsFromTable(table([row]));
    expect(mapping.id).toBe("numero");
    expect(extras).toEqual(["centro_de_custo"]);
    expect(tickets[0]).toMatchObject({
      id: 10,
      openedAt: "2026-11-03T13:00:00.000Z",
      solutionHours: 3.5,
      status: "Solucionado",
      priority: "Alta",
      type: "Incidente",
      firstResponseMin: 10,
      awaitingFirstResponse: false,
      reopened: true,
      dueAt: "2026-11-03T15:00:00.000Z",
      extra: { centro_de_custo: "TI" },
    });
  });
  it("em aberto sem resposta; linhas sem data são ignoradas; id repetido conta uma vez", () => {
    const open = {
      numero: 1,
      abertura: "2026-11-03",
      solucao: null,
      status: 2,
      segundos_primeira_resposta: 0,
    };
    const r = ticketsFromTable(table([open, open, { ...open, numero: 2, abertura: null }]));
    expect(r.tickets).toHaveLength(1);
    expect(r.skipped).toBe(1);
    expect(r.tickets[0]).toMatchObject({
      status: "Em aberto",
      awaitingFirstResponse: true,
      reopened: null,
    });
  });
  it("com histórico, guarda a espera corrida e sem fim de semana", () => {
    const wait = {
      ...row,
      abertura: "2026-11-06 10:00:00",
      solucao: "2026-11-10 10:00:00",
      historico_status: "2|261106100000,4|261106160000,2|261109100000,5|261110100000",
    };
    expect(ticketsFromTable(table([wait])).tickets[0]).toMatchObject({
      pendingHours: 66,
      pendingWeekdayHours: 18,
    });
    // sem histórico continua desconhecido
    expect(ticketsFromTable(table([row])).tickets[0]).toMatchObject({
      pendingHours: null,
      pendingWeekdayHours: null,
    });
  });
  it("fonte agregada é recusada com orientação", () => {
    expect(() => ticketsFromTable(table([{ equipe: "A", chamados: "42x15" }]))).toThrow(
      /uma linha por chamado/,
    );
  });
  it("filtro de prioridade e tipo aceita o número do GLPI", () => {
    const t = table([
      { prioridade: 4, tipo: 1, n: 1 },
      { prioridade: 2, tipo: 2, n: 2 },
    ]);
    expect(filterTable(t, { priority: "Alta" }).table.rows).toHaveLength(1);
    expect(filterTable(t, { type: "Requisição" }).table.rows[0].n).toBe(2);
  });
});
