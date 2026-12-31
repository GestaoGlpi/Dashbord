import { describe, expect, it } from "vitest";
import {
  alignedTrend,
  groupedComparison,
  highlights,
  pctChange,
  presetPeriods,
  ticketsIn,
} from "../compare";
import type { Ticket } from "../types";

const REF = "2026-12-17T12:00:00";
const mk = (id: number, day: string, p: Partial<Ticket> = {}): Ticket => ({
  id,
  title: "t",
  openedAt: new Date(`${day}T10:00:00`).toISOString(),
  firstResponseMin: 10,
  solutionHours: 5,
  status: "Solucionado",
  team: "A",
  technician: "Ana",
  category: "Rede",
  client: "C1",
  ...p,
});

describe("atalhos", () => {
  it("semana começa na segunda", () => {
    const p = presetPeriods("week", REF); // 17/12/2026 é quinta-feira
    expect(p.a).toEqual({ start: "2026-12-14", end: "2026-12-17" });
    expect(p.b).toEqual({ start: "2026-12-07", end: "2026-12-10" });
  });
  it("mês em andamento: os mesmos dias; no último dia, meses inteiros", () => {
    expect(presetPeriods("month", REF)).toEqual({
      a: { start: "2026-12-01", end: "2026-12-17" },
      b: { start: "2026-11-01", end: "2026-11-17" },
    });
    expect(presetPeriods("yoy", REF).b).toEqual({ start: "2025-12-01", end: "2025-12-17" });
    expect(presetPeriods("month", "2026-12-31T12:00:00")).toEqual({
      a: { start: "2026-12-01", end: "2026-12-31" },
      b: { start: "2026-11-01", end: "2026-11-30" },
    });
  });
  it("últimos 30 dias", () => {
    expect(presetPeriods("last30", REF)).toEqual({
      a: { start: "2026-11-18", end: "2026-12-17" },
      b: { start: "2026-10-19", end: "2026-11-17" },
    });
  });
});

describe("cálculos", () => {
  it("variação indisponível quando B é zero", () => {
    expect(pctChange(5, 0)).toBeNull();
    expect(pctChange(15, 10)).toBe(50);
  });
  it("tendência alinhada com valor ausente no excedente", () => {
    const list = [mk(1, "2026-12-01"), mk(2, "2026-11-01"), mk(3, "2026-11-01")];
    const pts = alignedTrend(
      list,
      {
        a: { start: "2026-12-01", end: "2026-12-02" },
        b: { start: "2026-11-01", end: "2026-11-03" },
      },
      "count",
      REF,
    );
    expect(pts.map((p) => [p.a, p.b])).toEqual([
      [1, 2],
      [0, 0],
      [null, 0],
    ]);
  });
  it("comparação agrupada limitada a 12 grupos", () => {
    const list = Array.from({ length: 20 }, (_, i) => mk(i, "2026-12-01", { team: `T${i}` }));
    expect(groupedComparison(list, [], "team", "count", REF)).toHaveLength(12);
  });
  it("destaques", () => {
    const a = [
      mk(1, "2026-12-01", { team: "A", solutionHours: 2 }),
      mk(2, "2026-12-01", { team: "B", solutionHours: 40 }),
    ];
    const b = [
      mk(3, "2026-11-01", { team: "A", solutionHours: 40 }),
      mk(4, "2026-11-01", { team: "B", solutionHours: 2 }),
    ];
    const h = highlights(ticketsIn(a, { start: "2026-12-01", end: "2026-12-31" }), b, "team", REF);
    expect(h.best?.group).toBe("A");
    expect(h.attention?.group).toBe("B");
  });
  it("a equipe que pede atenção não é também a que mais evoluiu", () => {
    // A: SLA de 50% para 60%, mas com 1 chamado a mais fora do prazo; B: SLA de 50% para 52%
    const many = (from: number, day: string, team: string, ok: number, late: number) =>
      Array.from({ length: ok + late }, (_, i) =>
        mk(from + i, day, { team, solutionHours: i < ok ? 2 : 40 }),
      );
    const h = highlights(
      [...many(0, "2026-12-01", "A", 3, 2), ...many(100, "2026-12-01", "B", 13, 12)],
      [...many(200, "2026-11-01", "A", 1, 1), ...many(300, "2026-11-01", "B", 12, 12)],
      "team",
      REF,
    );
    expect(h.attention?.group).toBe("A");
    expect(h.best).toEqual({ group: "B", text: "SLA subiu 2,0 p.p." });
    const only = highlights(
      many(0, "2026-12-01", "A", 3, 2),
      many(200, "2026-11-01", "A", 1, 1),
      "team",
      REF,
    );
    expect(only.attention?.group).toBe("A");
    expect(only.best).toBeNull();
  });
  it("melhora muito pequena não vira destaque", () => {
    const list = (from: number, day: string, hours: number) =>
      Array.from({ length: 4 }, (_, i) => mk(from + i, day, { team: "A", solutionHours: hours }));
    const best = (now: number, before: number) =>
      highlights(list(0, "2026-12-01", now), list(9, "2026-11-01", before), "team", REF).best;
    expect(best(5.5, 6)).toBeNull();
    expect(best(4, 6)).toEqual({ group: "A", text: "Solução média caiu 2,0 h" });
  });
});
