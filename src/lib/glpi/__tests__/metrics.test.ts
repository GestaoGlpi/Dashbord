import { describe, expect, it } from "vitest";
import {
  pickerMonths,
  classifyLatePct,
  computeKpis,
  filterTickets,
  isLate,
  periodInProgress,
  previousPeriodFilters,
  previousRange,
} from "../metrics";
import { ALL, EMPTY_FILTERS, type Ticket } from "../types";

const base: Ticket = {
  id: 1,
  title: "x",
  openedAt: "2026-11-10T10:00:00.000Z",
  firstResponseMin: 10,
  solutionHours: 5,
  status: "Solucionado",
  team: "Sistemas",
  technician: "Ana",
  category: "Rede",
  client: "Hotel Sol",
};
const REF = "2026-12-01T00:00:00.000Z";

describe("SLA", () => {
  it("solucionado fora do SLA acima de 24 h", () => {
    expect(isLate({ ...base, solutionHours: 24 }, REF)).toBe(false);
    expect(isLate({ ...base, solutionHours: 24.5 }, REF)).toBe(true);
  });
  it("aberto fora do SLA pela data de referência", () => {
    const open = {
      ...base,
      status: "Em aberto" as const,
      solutionHours: null,
      openedAt: "2026-11-30T12:00:00.000Z",
    };
    expect(isLate(open, REF)).toBe(false);
    expect(isLate(open, "2026-12-01T12:00:01.000Z")).toBe(true);
  });
});

describe("computeKpis", () => {
  const list: Ticket[] = [
    { ...base, id: 1, solutionHours: 2, reopened: false },
    { ...base, id: 2, solutionHours: 30, reopened: true },
    { ...base, id: 3, status: "Em aberto", solutionHours: null, firstResponseMin: 30 },
  ];
  const k = computeKpis(list, REF);
  it("SLA usa solucionados como denominador", () => {
    expect(k.solved).toBe(2);
    expect(k.slaPct).toBe(50);
  });
  it("média de solução só com solução informada", () => expect(k.avgSolutionHours).toBe(16));
  it("abertos e fora do SLA", () => {
    expect(k.open).toBe(1);
    expect(k.late).toBe(2);
  });
  it("reabertura só sobre histórico conhecido", () => {
    expect(k.reopenCoverage).toBe(2);
    expect(k.reopenPct).toBe(50);
  });
  it("sem histórico => null", () => expect(computeKpis([base], REF).reopenPct).toBeNull());
});

describe("classificação por categoria", () => {
  it.each([
    [31, "Crítico"],
    [30, "Estável"],
    [16, "Estável"],
    [15, "Eficiente"],
  ])("%d%% => %s", (pct, cls) => expect(classifyLatePct(pct)).toBe(cls));
});

describe("períodos", () => {
  it("filtra por meses, equipe e cliente", () => {
    const list = [
      base,
      { ...base, id: 2, openedAt: "2026-10-10T10:00:00Z" },
      { ...base, id: 3, team: "Infra" },
    ];
    expect(filterTickets(list, { ...EMPTY_FILTERS, months: ["2026-11"] }).map((t) => t.id)).toEqual(
      [1, 3],
    );
    expect(filterTickets(list, { ...EMPTY_FILTERS, team: "Infra" }).map((t) => t.id)).toEqual([3]);
    expect(filterTickets(list, { ...EMPTY_FILTERS, client: ALL }).length).toBe(3);
  });
  it("período anterior de meses", () => {
    expect(
      previousPeriodFilters({ ...EMPTY_FILTERS, months: ["2026-11", "2026-12"] })?.months,
    ).toEqual(["2026-09", "2026-10"]);
    expect(previousPeriodFilters({ ...EMPTY_FILTERS, months: ["2026-01"] })?.months).toEqual([
      "2025-12",
    ]);
  });
  it("período anterior de dias", () => {
    expect(
      previousPeriodFilters({ ...EMPTY_FILTERS, range: { start: "2026-12-01", end: "2026-12-10" } })
        ?.range,
    ).toEqual({
      start: "2026-11-21",
      end: "2026-11-30",
    });
  });
  it("período em andamento: compara só até o mesmo dia", () => {
    const months = (list: string[], today: string) =>
      previousPeriodFilters({ ...EMPTY_FILTERS, months: list }, today)!;
    expect(months(["2027-01"], "2027-01-12").range).toEqual({
      start: "2026-12-01",
      end: "2026-12-12",
    });
    expect(months(["2026-12", "2027-01"], "2027-01-12").range).toEqual({
      start: "2026-10-01",
      end: "2026-11-12",
    });
    // mês mais curto
    expect(months(["2027-03"], "2027-03-30").range!.end).toBe("2027-02-28");
    // último dia do mês, mês já encerrado e sem data: meses inteiros
    for (const today of ["2027-01-31", "2027-02-03", undefined])
      expect(previousPeriodFilters({ ...EMPTY_FILTERS, months: ["2027-01"] }, today)).toMatchObject(
        {
          months: ["2026-12"],
          range: null,
        },
      );
    // intervalo de datas: mês inteiro e dias soltos
    expect(previousRange("2027-01-01", "2027-01-31", "2027-01-12")).toEqual({
      start: "2026-12-01",
      end: "2026-12-12",
    });
    expect(previousRange("2027-01-05", "2027-01-20", "2027-01-12")).toEqual({
      start: "2026-12-28",
      end: "2027-01-04",
    });
    const f = (list: string[]) => ({ months: list, range: null });
    expect(periodInProgress(f(["2027-01"]), "2027-01-12")).toBe(true);
    expect(periodInProgress(f(["2027-01"]), "2027-01-31")).toBe(false);
    expect(periodInProgress(f(["2026-12"]), "2027-01-12")).toBe(false);
  });
});

describe("SLA do GLPI (prazo)", () => {
  const due = { ...base, openedAt: "2026-11-10T10:00:00.000Z", dueAt: "2026-11-10T18:00:00.000Z" };
  it("solucionado depois do prazo é atrasado mesmo abaixo de 24 h", () => {
    expect(isLate({ ...due, solutionHours: 9 }, REF)).toBe(true);
    expect(isLate({ ...due, solutionHours: 7 }, REF)).toBe(false);
  });
  it("aberto com prazo vencido", () => {
    const open = { ...due, status: "Em aberto" as const, solutionHours: null };
    expect(isLate(open, "2026-11-10T17:00:00.000Z")).toBe(false);
    expect(isLate(open, "2026-11-10T19:00:00.000Z")).toBe(true);
  });
  it("prazo longo: 30 h sem atraso", () => {
    expect(isLate({ ...base, dueAt: "2026-11-12T10:00:00.000Z", solutionHours: 30 }, REF)).toBe(
      false,
    );
  });
});

describe("meses do seletor de período", () => {
  it("inclui os meses do calendário mesmo sem chamados carregados", () => {
    const m = pickerMonths([], 3, new Date(2026, 11, 21));
    expect(m).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(pickerMonths(["2024-05"], 2, new Date(2026, 0, 5))).toEqual([
      "2024-05",
      "2025-12",
      "2026-01",
    ]);
  });
});
