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
    expect(p.a).toEqual({ start: "2026-12-14", end: "2026-12-20" });
    expect(p.b).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
  it("mês completo e ano anterior", () => {
    expect(presetPeriods("month", REF)).toEqual({
      a: { start: "2026-12-01", end: "2026-12-31" },
      b: { start: "2026-11-01", end: "2026-11-30" },
    });
    expect(presetPeriods("yoy", REF).b).toEqual({ start: "2025-12-01", end: "2025-12-31" });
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
});
