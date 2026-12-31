import { describe, expect, it } from "vitest";
import {
  AUTO_PREVIOUS,
  compareTable,
  isPerTicketTable,
  keepLastValidKpis,
  prettyColumn,
  filterValuesOf,
  computeKpiFromTable,
  COUNT_ROWS,
  periodColumnOf,
  detectTicketColumns,
  maskUrl,
  normalizeJsonPayload,
  parseTicketIds,
  toNumber,
  validateJsonUrl,
} from "../json-source";
import { previousRange } from "../metrics";

// Mesmo formato do PowerDash (valores fictícios)
const powerdash = {
  name: "Técnico X - chamados",
  comment: "",
  data: [
    {
      semana: "14/12/2026 a 20/12/2026",
      total_chamados_glpi: 300,
      atendidos: 50,
      pct_participacao: "16.67%",
      tickets_pendentes: "1201, 1202, 1203",
    },
    {
      semana: "07/12/2026 a 13/12/2026",
      total_chamados_glpi: 280,
      atendidos: 41,
      pct_participacao: "14.64%",
      tickets_pendentes: "1150",
    },
    {
      semana: "30/11/2026 a 06/12/2026",
      total_chamados_glpi: 310,
      atendidos: 44,
      pct_participacao: "14.19%",
      tickets_pendentes: "Nenhum",
    },
  ],
};

describe("fonte JSON", () => {
  it("normaliza o formato PowerDash", () => {
    const t = normalizeJsonPayload(powerdash);
    expect(t.name).toBe("Técnico X - chamados");
    expect(t.comment).toBeNull();
    expect(t.columns).toEqual([
      "semana",
      "total_chamados_glpi",
      "atendidos",
      "pct_participacao",
      "tickets_pendentes",
    ]);
    expect(t.rows).toHaveLength(3);
  });
  it("aceita lista direta e objetos aninhados", () => {
    const t = normalizeJsonPayload([
      { a: 1, b: { x: 1 } },
      { a: 2, c: "z" },
    ]);
    expect(t.columns).toEqual(["a", "b", "c"]);
    expect(t.rows[0].b).toBe('{"x":1}');
  });
  it("rejeita formato sem lista", () => {
    expect(() => normalizeJsonPayload({ name: "x" })).toThrow(/Formato não reconhecido/);
  });
  it("números, percentuais e formato brasileiro", () => {
    expect(toNumber("19.86%")).toBe(19.86);
    expect(toNumber("1.234,5")).toBe(1234.5);
    expect(toNumber("12,5")).toBe(12.5);
    expect(toNumber(7)).toBe(7);
    expect(toNumber("Nenhum")).toBeNull();
    expect(toNumber("14/12/2026 a 20/12/2026")).toBeNull();
  });
  it("extrai números de chamado", () => {
    expect(parseTicketIds("34202, 34204, 34239")).toEqual([34202, 34204, 34239]);
    expect(parseTicketIds("#33202")).toEqual([33202]);
    expect(parseTicketIds("Nenhum")).toEqual([]);
    expect(parseTicketIds(1150)).toEqual([1150]);
  });
  it("detecta colunas de chamados", () => {
    expect(detectTicketColumns(normalizeJsonPayload(powerdash))).toEqual(["tickets_pendentes"]);
    expect(
      detectTicketColumns({ columns: ["id", "titulo"], rows: [{ id: 10, titulo: "x" }] }),
    ).toEqual(["id"]);
    expect(
      detectTicketColumns({ columns: ["chamados"], rows: [{ chamados: 49 }, { chamados: 47 }] }),
    ).toEqual([]);
    expect(
      detectTicketColumns({ columns: ["total_chamados"], rows: [{ total_chamados: 300 }] }),
    ).toEqual([]);
  });
  it("valida URL e mascara token", () => {
    expect(validateJsonUrl("ftp://x").ok).toBe(false);
    expect(validateJsonUrl("https://u:p@glpi.x/a").ok).toBe(false);
    expect(
      validateJsonUrl("https://glpi.x/plugins/powerdash/front/ajax/graphic.json.php?token=abc").ok,
    ).toBe(true);
    expect(maskUrl("https://glpi.x/g.json.php?token=abc123&x=1")).toBe(
      "https://glpi.x/g.json.php?token=•••&x=1",
    );
  });
});

import { combineTables } from "../json-source";

describe("combinação de fontes", () => {
  const a = normalizeJsonPayload({
    name: "Ana",
    data: [
      { semana: "S1", atendidos_ana: 10, pct: "5%" },
      { semana: "S2", atendidos_ana: 12, pct: "6%" },
    ],
  });
  const b = normalizeJsonPayload({
    name: "Bruno",
    data: [
      { semana: "S1", atendidos_bruno: 7, pct: "3%" },
      { semana: "S3", atendidos_bruno: 4, pct: "2%" },
    ],
  });
  it("alinha pelo rótulo e usa a N-ésima coluna numérica", () => {
    const t = combineTables(
      [
        { name: "Ana", table: a },
        { name: "Bruno", table: b },
      ],
      0,
    );
    expect(t.columns).toEqual(["semana", "Ana", "Bruno"]);
    expect(t.rows).toEqual([
      { semana: "S1", Ana: 10, Bruno: 7 },
      { semana: "S2", Ana: 12 },
      { semana: "S3", Bruno: 4 },
    ]);
    expect(
      combineTables(
        [
          { name: "Ana", table: a },
          { name: "Bruno", table: b },
        ],
        1,
      ).rows[0],
    ).toEqual({ semana: "S1", Ana: 5, Bruno: 3 });
  });
});

describe("avisos da fonte", () => {
  it("mostra o aviso do PowerDash em vez de 'formato não reconhecido'", () => {
    expect(() => normalizeJsonPayload({ Warning: "JSON não encontrado" })).toThrow(
      /A fonte respondeu: “JSON não encontrado”/,
    );
    expect(() => normalizeJsonPayload({ error: "Token inválido" })).toThrow(/Token inválido/);
    expect(() => normalizeJsonPayload({ outra: 1 })).toThrow(/Formato não reconhecido/);
  });
});

import { filterTable, kpiValue, parsePeriodCell } from "../json-source";

describe("filtros do painel em tabelas JSON", () => {
  const t = normalizeJsonPayload({
    data: [
      {
        semana: "14/12/2026 a 20/12/2026",
        equipe: "Sistemas",
        atendidos: 10,
        chamados_pendentes_ana: "30201, 30217",
      },
      {
        semana: "07/12/2026 a 13/12/2026",
        equipe: "Infraestrutura",
        atendidos: 5,
        chamados_pendentes_ana: "Nenhum",
      },
      {
        semana: "23/11/2026 a 29/11/2026",
        equipe: "Sistemas",
        atendidos: 7,
        chamados_pendentes_ana: "29001",
      },
    ],
  });
  it("interpreta períodos em texto", () => {
    expect(parsePeriodCell("14/12/2026 a 20/12/2026")).toEqual({
      start: "2026-12-14",
      end: "2026-12-20",
    });
    expect(parsePeriodCell("nov/26")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(parsePeriodCell("2026-02")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(parsePeriodCell("Sistemas")).toBeNull();
  });
  it("recorta por período e equipe", () => {
    const r = filterTable(t, {
      start: "2026-12-01 00:00:00",
      end: "2026-12-31 23:59:59",
      team: "infraestrutura",
    });
    expect(r.table.rows.map((x) => x.atendidos)).toEqual([5]);
    expect(r.applied).toEqual(["período (semana)", "equipe (equipe)"]);
  });
  it("avisa quando não há coluna para o filtro", () => {
    expect(filterTable(t, { client: "Hotel Sol" }).ignored).toEqual(["cliente"]);
    expect(filterTable(t, { start: "1900-01-01", end: "2999-12-31" }).applied).toEqual([]);
  });
  it("reconhece chamados pelo conteúdo, mesmo com nome de contagem", () => {
    expect(detectTicketColumns(t)).toEqual(["chamados_pendentes_ana"]);
  });
  it("indicadores", () => {
    expect(kpiValue(t.rows, "atendidos", "sum")).toBe(22);
    expect(kpiValue(t.rows, "atendidos", "first")).toBe(10);
    expect(kpiValue(t.rows, "atendidos", "avg")).toBeCloseTo(7.33, 1);
    expect(kpiValue([], "atendidos", "sum")).toBeNull();
  });
});

import { sourcesForTeam } from "../json-source";

describe("equipe cadastrada na fonte", () => {
  const src = [
    { name: "Ariene", team: "Sistemas" },
    { name: "Carlos", team: "Infraestrutura" },
    { name: "Geral", team: null },
  ];
  it("filtra pela equipe da fonte, mantendo as sem equipe", () => {
    expect(sourcesForTeam(src, "infraestrutura").entries.map((s) => s.name)).toEqual([
      "Carlos",
      "Geral",
    ]);
    expect(sourcesForTeam(src, "Inovação").entries.map((s) => s.name)).toEqual(["Geral"]);
    expect(sourcesForTeam(src, null)).toMatchObject({ applied: false });
    expect(sourcesForTeam([{ name: "x", team: null }], "Sistemas").applied).toBe(false);
  });
});

describe("colunas de equipe com outros nomes", () => {
  const t = normalizeJsonPayload({
    data: [
      {
        equipa: "Infraestrutura",
        tecnico: "Deivid",
        chamados: "42x15",
        variacao_chamados_pct: "-64.29%",
      },
      { equipa: "Inovação", tecnico: "Carlos", chamados: "3x1", variacao_chamados_pct: "-66.67%" },
      {
        equipa: "Infraestrutura",
        tecnico: "Eduardo",
        chamados: "34x39",
        variacao_chamados_pct: "14.71%",
      },
    ],
  });
  it("filtra pela coluna 'equipa' (grafia de Portugal)", () => {
    const r = filterTable(t, { team: "Infraestrutura", start: "2026-11-01", end: "2026-12-31" });
    expect(r.table.rows.map((x) => x.tecnico)).toEqual(["Deivid", "Eduardo"]);
    expect(r.applied).toEqual(["equipe (equipa)"]);
    expect(r.ignored).toEqual(["período"]);
  });
  it("acentos e maiúsculas não atrapalham", () => {
    expect(filterTable(t, { team: "inovacao" }).table.rows.map((x) => x.tecnico)).toEqual([
      "Carlos",
    ]);
  });
});

describe("quadrados com lista de chamados (contagem por período)", () => {
  const table = {
    columns: ["chamado_id", "data"],
    rows: [
      { chamado_id: 1, data: "2026-10-05 09:00:00" },
      { chamado_id: 2, data: "2026-10-20 10:00:00" },
      { chamado_id: 3, data: "2026-11-02 08:00:00" },
      { chamado_id: 4, data: "2026-11-15 08:00:00" },
      { chamado_id: 5, data: "2026-11-30 18:00:00" },
    ],
  };

  it("acha a coluna de data e calcula o período anterior de mesmo tamanho", () => {
    expect(periodColumnOf(table)).toBe("data");
    expect(previousRange("2026-11-01", "2026-11-30")).toEqual({
      start: "2026-10-01",
      end: "2026-10-31",
    });
    expect(previousRange("2026-01-01", "2026-03-31")).toEqual({
      start: "2025-10-01",
      end: "2025-12-31",
    });
    expect(previousRange("2026-11-10", "2026-11-16")).toEqual({
      start: "2026-11-03",
      end: "2026-11-09",
    });
  });

  it("conta os chamados do período e compara com o anterior", () => {
    const r = computeKpiFromTable(
      table,
      { valueColumn: COUNT_ROWS, previousColumn: AUTO_PREVIOUS },
      { start: "2026-11-01", end: "2026-11-30" },
    );
    expect(r).toEqual({
      value: 3,
      previous: 2,
      periodApplied: true,
      periodActive: true,
      ignored: [],
    });
  });

  it("sem coluna de data, não aplica o período nem calcula variação automática", () => {
    const r = computeKpiFromTable(
      { columns: ["chamados"], rows: [{ chamados: 1233 }] },
      { valueColumn: "chamados", previousColumn: AUTO_PREVIOUS },
      { start: "2026-11-01", end: "2026-11-30" },
    );
    expect(r).toEqual({
      value: 1233,
      previous: null,
      periodApplied: false,
      periodActive: true,
      ignored: [],
    });
  });
});

describe("tabela comparativa (uma linha por chamado)", () => {
  const table = {
    columns: ["equipa", "tecnico", "chamado_id", "data", "seg_resolucao"],
    rows: [
      {
        equipa: "Sistemas",
        tecnico: "Ana",
        chamado_id: 1,
        data: "2026-10-05 09:00:00",
        seg_resolucao: 3600,
      },
      {
        equipa: "Sistemas",
        tecnico: "Ana",
        chamado_id: 2,
        data: "2026-11-03 09:00:00",
        seg_resolucao: 7200,
      },
      {
        equipa: "Sistemas",
        tecnico: "Ana",
        chamado_id: 3,
        data: "2026-11-10 09:00:00",
        seg_resolucao: 10800,
      },
      {
        equipa: "Infraestrutura",
        tecnico: "Bruno",
        chamado_id: 4,
        data: "2026-11-12 09:00:00",
        seg_resolucao: 90000,
      },
    ],
  };

  it("agrupa, conta e compara com o período anterior", () => {
    const r = compareTable(table, {}, { start: "2026-11-01", end: "2026-11-30" });
    expect(r.columns).toEqual([
      "equipa",
      "tecnico",
      "chamados",
      "variacao_chamados_pct",
      "resolucao",
      "variacao_resolucao_pct",
    ]);
    const ana = r.rows.find((x) => x.tecnico === "Ana")!;
    expect(ana.chamados).toBe("1x2");
    expect(ana.variacao_chamados_pct).toBe("100.00%");
    expect(ana.resolucao).toBe("0d 1h 0m x 0d 2h 30m");
    expect(ana.variacao_resolucao_pct).toBe("150.00%");
    expect(r.rows.find((x) => x.tecnico === "Bruno")!.resolucao).toBe("0d 0h 0m x 1d 1h 0m");
  });

  it("reconhece a fonte com uma linha por chamado (agrupamento automático)", () => {
    expect(isPerTicketTable(table)).toBe(true);
    expect(
      isPerTicketTable({
        columns: ["chamado_id", "data"],
        rows: [{ chamado_id: 1, data: "2026-11-01" }],
      }),
    ).toBe(false);
  });

  it("resumo por técnico e dia (soma_seg_…): soma o período e calcula a média", () => {
    const t = {
      columns: [
        "equipa",
        "tecnico",
        "dia",
        "chamados",
        "soma_seg_resp_media",
        "soma_seg_tempo_nossa_mao",
      ],
      rows: [
        {
          equipa: "Sistemas",
          tecnico: "Ana",
          dia: "2026-10-10",
          chamados: 2,
          soma_seg_resp_media: 7200,
          soma_seg_tempo_nossa_mao: 3600,
        },
        {
          equipa: "Sistemas",
          tecnico: "Ana",
          dia: "2026-11-03",
          chamados: 1,
          soma_seg_resp_media: 3600,
          soma_seg_tempo_nossa_mao: 0,
        },
        {
          equipa: "Sistemas",
          tecnico: "Ana",
          dia: "2026-11-20",
          chamados: 3,
          soma_seg_resp_media: 18000,
          soma_seg_tempo_nossa_mao: 10800,
        },
      ],
    };
    expect(isPerTicketTable(t)).toBe(true);
    const r = compareTable(t, {}, { start: "2026-11-01", end: "2026-11-30" });
    expect(r.columns).toEqual([
      "equipa",
      "tecnico",
      "chamados",
      "variacao_chamados_pct",
      "resp_media",
      "variacao_resp_media_pct",
      "tempo_nossa_mao",
      "variacao_nossa_mao_pct",
    ]);
    expect(r.rows[0]).toEqual({
      equipa: "Sistemas",
      tecnico: "Ana",
      chamados: "2x4",
      variacao_chamados_pct: "100.00%",
      resp_media: "0d 1h 0m x 0d 1h 30m",
      variacao_resp_media_pct: "50.00%",
      tempo_nossa_mao: "0d 0h 30m x 0d 0h 45m",
      variacao_nossa_mao_pct: "50.00%",
    });
  });

  it("aplica o filtro de equipe pela coluna da fonte", () => {
    const r = compareTable(
      table,
      {},
      { start: "2026-11-01", end: "2026-11-30", team: "infraestrutura" },
    );
    expect(r.rows.map((x) => x.tecnico)).toEqual(["Bruno"]);
    expect(r.applied.some((a) => a.startsWith("equipe"))).toBe(true);
  });
});

describe("quadrados: falha da fonte mantém o último valor válido", () => {
  const ok = { value: 10, previous: 8, sourceName: "A" };
  const fail = { value: null, previous: null, sourceName: "A", error: "404 Not Found" };
  it("usa o valor anterior e guarda o motivo", () => {
    expect(keepLastValidKpis({ total: ok }, { total: fail }).total).toEqual({
      ...ok,
      staleError: "404 Not Found",
    });
  });
  it("sem valor anterior (ou de outra fonte) mostra a falha; ao voltar, limpa o aviso", () => {
    expect(keepLastValidKpis(undefined, { total: fail }).total).toEqual(fail);
    expect(keepLastValidKpis({ total: { ...ok, sourceName: "B" } }, { total: fail }).total).toEqual(
      fail,
    );
    expect(
      keepLastValidKpis({ total: { ...ok, staleError: "x" } }, { total: ok }).total?.staleError,
    ).toBeUndefined();
  });
});

it("nome de coluna para exibição", () => {
  expect(prettyColumn("variacao_resp_media_pct")).toBe("Variação resposta média (%)");
  expect(prettyColumn("tecnico")).toBe("Técnico");
  expect(prettyColumn("SLA")).toBe("SLA");
});

describe("filtros de técnico e categoria em fontes JSON", () => {
  const t = {
    columns: ["equipa", "tecnico", "categoria", "chamados"],
    rows: [
      { equipa: "Sistemas", tecnico: "Ana Souza", categoria: "ERP", chamados: 3 },
      { equipa: "Infraestrutura", tecnico: "Bruno Reis", categoria: "Rede", chamados: 5 },
    ],
  };
  it("recorta quando há coluna e avisa quando não há", () => {
    const r = filterTable(t, { technician: "ana souza", client: "Matriz" });
    expect(r.table.rows.map((x) => x.chamados)).toEqual([3]);
    expect(r.applied).toEqual(["técnico (tecnico)"]);
    expect(r.ignored).toEqual(["cliente"]);
    expect(filterTable(t, { category: "Rede" }).table.rows).toHaveLength(1);
  });
  it("lista os valores disponíveis para os filtros", () => {
    const v = filterValuesOf(t);
    expect(v.teams).toEqual(["Sistemas", "Infraestrutura"]);
    expect(v.people[1]).toEqual({ technician: "Bruno Reis", team: "Infraestrutura" });
    expect(v.clients).toEqual([]);
  });
});
