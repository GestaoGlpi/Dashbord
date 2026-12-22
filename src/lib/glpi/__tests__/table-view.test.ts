import { describe, expect, it } from "vitest";
import {
  nextSort,
  pairVariation,
  parseDuration,
  parsePair,
  planColumns,
  shortDuration,
  sortRows,
} from "../table-view";

describe("tabelas: anterior x atual", () => {
  it("entende contagens e durações", () => {
    expect(parsePair("42x15")).toEqual({ previous: 42, current: 15, duration: false });
    expect(parsePair("0d 2h 0m x 1d 0h 30m")).toEqual({
      previous: 7200,
      current: 88200,
      duration: true,
    });
    for (const v of ["Xavier", "Max Lima", "10", "x", null, "a x b"])
      expect(parsePair(v)).toBeNull();
    expect(parseDuration("")).toBeNull();
    expect([3000, 9600, 7200, 147240, 86400].map(shortDuration)).toEqual([
      "50m",
      "2h 40m",
      "2h",
      "1d 16h",
      "1d",
    ]);
  });

  it("a variação entra na coluna do par, inclusive tempo_nossa_mao", () => {
    const columns = [
      "tecnico",
      "chamados",
      "variacao_chamados_pct",
      "tempo_nossa_mao",
      "variacao_nossa_mao_pct",
      "variacao_solta_pct",
    ];
    const rows = [
      {
        tecnico: "Ana",
        chamados: "42x15",
        variacao_chamados_pct: "-64.29%",
        tempo_nossa_mao: "0d 1h 0m x 0d 2h 0m",
        variacao_nossa_mao_pct: "100.00%",
        variacao_solta_pct: "1%",
      },
    ];
    expect(planColumns(columns, rows)).toEqual([
      { kind: "plain", column: "tecnico" },
      { kind: "pair", column: "chamados", variation: "variacao_chamados_pct", duration: false },
      {
        kind: "pair",
        column: "tempo_nossa_mao",
        variation: "variacao_nossa_mao_pct",
        duration: true,
      },
      { kind: "plain", column: "variacao_solta_pct" },
    ]);
  });

  it("tabela comum fica como está", () => {
    expect(planColumns(["a", "b"], [{ a: "x", b: 1 }]).every((c) => c.kind === "plain")).toBe(true);
  });

  it("variação: usa a da fonte, calcula se faltar e respeita N/A", () => {
    const p = { previous: 10, current: 15, duration: false };
    expect(pairVariation(p, "-64.29%")).toBeCloseTo(-64.29);
    expect(pairVariation(p, null)).toBe(50);
    expect(pairVariation(p, "N/A")).toBeNull();
    expect(pairVariation({ ...p, previous: 0 }, undefined)).toBeNull();
  });
});

describe("ordenação", () => {
  const sort = (v: unknown[], dir: "asc" | "desc") => sortRows(v, (x) => x, dir);
  it("números, pares pelo atual, durações, datas e texto; vazios no fim", () => {
    expect(sort([2, null, 10, 1], "desc")).toEqual([10, 2, 1, null]);
    expect(sort(["9x1", "1x30", "5x4"], "desc")).toEqual(["1x30", "5x4", "9x1"]);
    expect(sort(["1d 0h 0m", "0d 5h 0m"], "asc")).toEqual(["0d 5h 0m", "1d 0h 0m"]);
    expect(sort(["02/12/2026", "30/11/2026"], "asc")).toEqual(["30/11/2026", "02/12/2026"]);
    expect(sort(["Érica", "Bruno", "", "ana"], "asc")).toEqual(["ana", "Bruno", "Érica", ""]);
  });
  it("terceiro clique volta à ordem original", () => {
    const a = nextSort(null, "c", "desc");
    const b = nextSort(a, "c", "desc");
    expect([a?.dir, b?.dir, nextSort(b, "c", "desc")]).toEqual(["desc", "asc", null]);
    expect(nextSort(a, "outra", "asc")).toEqual({ column: "outra", dir: "asc" });
  });
});
