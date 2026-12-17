import { describe, expect, it } from "vitest";
import {
  aggregate,
  applyVisualFilters,
  EMPTY_VISUAL_FILTERS,
  moveItem,
  normalizeHeight,
  ticketsForMetric,
  WIDGET_TEMPLATES,
} from "../widgets";
import type { Ticket } from "../types";

const REF = "2026-12-01T00:00:00.000Z";
const mk = (id: number, p: Partial<Ticket> = {}): Ticket => ({
  id,
  title: "t",
  openedAt: "2026-11-10T10:00:00.000Z",
  firstResponseMin: 10,
  solutionHours: 5,
  status: "Solucionado",
  team: "A",
  technician: "Ana",
  category: "Rede",
  client: "C1",
  ...p,
});
const list = [
  mk(1),
  mk(2, { team: "B", solutionHours: 40 }),
  mk(3, { team: "B", status: "Em aberto", solutionHours: null }),
];

describe("altura", () => {
  it("normaliza positiva e inteira", () => {
    expect(normalizeHeight("400.6")).toBe(401);
    expect(normalizeHeight("0")).toBeNull();
    expect(normalizeHeight("-5")).toBeNull();
    expect(normalizeHeight("abc")).toBeNull();
  });
});

describe("filtros visuais", () => {
  it("equipe, status e sla", () => {
    expect(
      applyVisualFilters(list, { ...EMPTY_VISUAL_FILTERS, team: ["B"] }, REF).map((t) => t.id),
    ).toEqual([2, 3]);
    expect(
      applyVisualFilters(list, { ...EMPTY_VISUAL_FILTERS, status: "open" }, REF).map((t) => t.id),
    ).toEqual([3]);
    expect(
      applyVisualFilters(list, { ...EMPTY_VISUAL_FILTERS, sla: "out" }, REF).map((t) => t.id),
    ).toEqual([2, 3]);
    expect(
      applyVisualFilters(list, { ...EMPTY_VISUAL_FILTERS, query: "equipe:A" }, REF).map(
        (t) => t.id,
      ),
    ).toEqual([1]);
  });
});

describe("agregação", () => {
  it("contagem por equipe ordenada", () => {
    const r = aggregate(
      list,
      { metric: "count", groupBy: "team", limit: 0, filters: EMPTY_VISUAL_FILTERS },
      REF,
    );
    expect(r.rows.map((x) => [x.key, x.value])).toEqual([
      ["B", 2],
      ["A", 1],
    ]);
  });
  it("limite", () => {
    const r = aggregate(
      list,
      { metric: "count", groupBy: "team", limit: 1, filters: EMPTY_VISUAL_FILTERS },
      REF,
    );
    expect(r.rows).toHaveLength(1);
  });
  it("aviso sem histórico de reabertura", () => {
    const r = aggregate(
      list,
      { metric: "reopen_pct", groupBy: "none", limit: 0, filters: EMPTY_VISUAL_FILTERS },
      REF,
    );
    expect(r.rows[0].value).toBe(0);
    expect(r.warning).toMatch(/Sem histórico/);
  });
  it("detalhamento por métrica", () => {
    expect(ticketsForMetric(list, "open", REF).map((t) => t.id)).toEqual([3]);
    expect(ticketsForMetric(list, "late", REF).map((t) => t.id)).toEqual([2, 3]);
    expect(ticketsForMetric(list, "avg_solution", REF).map((t) => t.id)).toEqual([1, 2]);
  });
  it("sete modelos prontos, Top Requerentes com 5", () => {
    expect(WIDGET_TEMPLATES).toHaveLength(7);
    expect(WIDGET_TEMPLATES.find((t) => t.id === "top-requesters")?.config.limit).toBe(5);
  });
});

describe("posição", () => {
  it("move itens", () => {
    expect(moveItem([1, 2, 3, 4], 2, "first")).toEqual([3, 1, 2, 4]);
    expect(moveItem([1, 2, 3, 4], 2, "up")).toEqual([1, 3, 2, 4]);
    expect(moveItem([1, 2, 3, 4], 1, "down")).toEqual([1, 3, 2, 4]);
    expect(moveItem([1, 2, 3, 4], 0, "last")).toEqual([2, 3, 4, 1]);
  });
});
