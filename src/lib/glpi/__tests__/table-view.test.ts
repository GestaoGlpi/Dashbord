import { describe, expect, it } from "vitest";
import {
  barColumns,
  barValue,
  continuesGroup,
  groupColumns,
  initials,
  nextSort,
  pairVariation,
  parseDuration,
  parsePair,
  planColumns,
  shortDuration,
  sortRows,
  visibleRows,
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

describe("leitura visual", () => {
  const rows = [
    { cliente: "A", categoria: "x", total_do_cliente: "3x5", chamados: "1x4" },
    { cliente: "A", categoria: "y", total_do_cliente: "3x5", chamados: "2x1" },
    { cliente: "B", categoria: "x", total_do_cliente: "2x2", chamados: "2x2" },
  ];
  const views = planColumns(Object.keys(rows[0]), rows);

  it("agrupa a primeira coluna e os totais que a repetem", () => {
    const grouped = groupColumns(views, rows);
    expect([...grouped]).toEqual(["cliente", "total_do_cliente"]);
    expect(continuesGroup(views, rows, 0)).toBe(false);
    expect(continuesGroup(views, rows, 1)).toBe(true);
    expect(continuesGroup(views, rows, 2)).toBe(false);
  });

  it("não esconde totais que variam dentro do grupo nem agrupa números ou linhas sem repetição", () => {
    const varies = rows.map((r, i) => ({ ...r, total_do_cliente: `1x${i}` }));
    expect([...groupColumns(planColumns(Object.keys(rows[0]), varies), varies)]).toEqual([
      "cliente",
    ]);
    const nums = [{ dia: "1" }, { dia: "1" }, { dia: "2" }];
    expect(groupColumns(planColumns(["dia"], nums), nums).size).toBe(0);
    const unique = [{ mes: "jan" }, { mes: "fev" }, { mes: "mar" }];
    expect(groupColumns(planColumns(["mes"], unique), unique).size).toBe(0);
  });

  it("dá barra só à primeira quantidade e às taxas altas", () => {
    const t = [
      {
        posicao: 1,
        tecnico: "A",
        chamados: "9x10",
        fora: 2,
        dentro_do_sla: "80% x 90%",
        taxa: "3%",
      },
      { posicao: 2, tecnico: "B", chamados: 5, fora: 1, dentro_do_sla: "70% x 60%", taxa: "4%" },
    ];
    const bars = barColumns(planColumns(Object.keys(t[0]), t), t);
    expect([...bars]).toEqual([
      ["chamados", 10],
      ["dentro_do_sla", 100],
    ]);
    expect(barValue("9x10")).toBe(10);
  });

  it("mostra tabelas curtas inteiras e resume as longas", () => {
    expect(visibleRows(8, 260)).toBe(8);
    expect(visibleRows(10, 260)).toBe(10);
    expect(visibleRows(20, 420)).toBe(8);
    expect(visibleRows(20, 1200)).toBe(20);
  });

  it("monta as iniciais do técnico", () => {
    expect(initials("Ana de Souza")).toBe("AS");
    expect(initials("Bia")).toBe("B");
  });
});
