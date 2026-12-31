// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DashboardParams } from "../../glpi/sql-params";

const dir = mkdtempSync(path.join(tmpdir(), "painel-prontos-"));
process.env.DATA_DIR = dir;
const { deleteSetting, readDoc, writeDoc, writeSetting } = await import("../db.server");
const { ensureLocalDb, runLocalQuery } = await import("../local-db.server");
const { ticketsFromTable } = await import("../../glpi/json-tickets");
const { READY_PANELS, READY_QUERIES, readyQuery } = await import("../../glpi/ready-panels");

const NOW = new Date("2026-12-10T15:00:00Z");
const base = {
  titulo: "x",
  solucao: null as string | null,
  atualizacao: "2026-11-10 10:00:00",
  prazo_sla: null as string | null,
  status: 2,
  prioridade: 3,
  tipo: 1,
  segundos_primeira_resposta: 600,
  equipe: "Sistemas",
  tecnico: "Ana Souza",
  requerente: "João",
  categoria: "Cadastro",
  cliente: "Hotel Sol",
  localizacao: null,
  reaberturas: 0,
  vinculado: 0,
  primeira_resposta: null as string | null,
  interacoes: 0,
  historico_status: "",
  historico_equipes: "",
  historico_tecnicos: "",
};
const rows = [
  // outubro (período anterior): 6 h de atendimento, direto
  {
    ...base,
    numero: 1,
    abertura: "2026-10-06 10:00:00",
    solucao: "2026-10-07 10:00:00",
    status: 5,
    historico_status: "2|261006100000,5|261007100000",
  },
  // novembro: transferido de Infraestrutura para Sistemas, 3 h pendente, 1 h depois do prazo
  {
    ...base,
    numero: 2,
    abertura: "2026-11-03 10:00:00",
    solucao: "2026-11-04 16:00:00",
    prazo_sla: "2026-11-04 12:00:00",
    status: 6,
    categoria: "Rede",
    interacoes: 3,
    primeira_resposta: "2026-11-03 22:00:00",
    historico_status: "2|261103100000,4|261104100000,2|261104130000,5|261104160000",
    historico_equipes:
      "+Infraestrutura (2)|261103100000,-Infraestrutura (2)|261103140000,+Sistemas (1)|261103140000",
    historico_tecnicos: "+Reis Bruno (8)|261103100000,+Souza Ana (7)|261103140000",
  },
  // novembro: primeiro contato
  {
    ...base,
    numero: 3,
    abertura: "2026-11-05 09:00:00",
    solucao: "2026-11-06 09:00:00",
    status: 5,
    interacoes: 1,
    historico_status: "2|261105090000,5|261106090000",
  },
  // novembro: em aberto e pendente
  {
    ...base,
    numero: 4,
    abertura: "2026-11-20 09:00:00",
    status: 4,
    tecnico: "Bruno Reis",
    equipe: "Infraestrutura",
    historico_status: "4|261120090000",
  },
];
const NOV = { inicio: "2026-11-01 00:00:00", fim: "2026-11-30 23:59:59" };
const load = (list: Record<string, unknown>[]) =>
  writeDoc(
    "dataset",
    {
      source: "json",
      referenceDate: NOW.toISOString(),
      syncedAt: NOW.toISOString(),
      tickets: ticketsFromTable(
        { columns: Object.keys(list[0]), rows: list as never },
        { now: NOW },
      ).tickets,
    },
    null,
  );
const run = (id: string, params: Partial<DashboardParams> = NOV) =>
  runLocalQuery(readyQuery(`pronto:${id}`)!.sql, params);

beforeAll(() => load(rows));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("painéis prontos", () => {
  it("todas as consultas rodam, com e sem período", async () => {
    for (const q of READY_QUERIES) {
      const a = await runLocalQuery(q.sql, NOV);
      expect(a.columns.length, q.id).toBeGreaterThan(0);
      for (const c of [q.view.labelColumn, ...(q.view.ticketColumns ?? [])])
        if (c) expect(a.columns, q.id).toContain(c);
      const all = await runLocalQuery(q.sql, {});
      expect(JSON.stringify(all.rows), q.id).not.toMatch(/\dx\d| x \d/);
    }
  }, 30_000);

  it("cada consulta está em um painel e todo item existe", () => {
    const used = READY_PANELS.flatMap((p) => p.items).filter((i) => !i.startsWith("# "));
    expect(used.every((i) => readyQuery(i))).toBe(true);
    expect([...used].sort()).toEqual(READY_QUERIES.map((q) => q.id).sort());
  });

  it("tempos seguem a mesma conta das queries do PowerDash", async () => {
    const r = await run("primeira-resposta-solucao");
    // a fórmula desconta 2/7 de dia (6,86 h) mesmo dentro da semana
    // nº 2: 30 h → 23,14 h, com 3 h pendente; nº 3: 24 h → 17,14 h
    expect(r.rows).toEqual([
      expect.objectContaining({
        tecnico: "Ana Souza",
        chamados: "1x2",
        resolucao: "0d 17h 8m x 0d 20h 8m",
        tempo_nossa_mao: "0d 17h 8m x 0d 18h 38m",
      }),
    ]);
  });

  it("atraso desconta só a espera depois do prazo", async () => {
    const r = await run("categorias-fora-sla");
    expect(r.rows.find((x) => x.categoria === "Rede")).toMatchObject({
      fora_do_prazo: "0x1",
      atraso_medio: "0d 4h 0m",
      atraso_nossa_mao: "0d 3h 0m",
    });
  });

  it("transferências mostram de quem, para quem e o tempo antes da troca", async () => {
    const r = await run("transferencias-detalhe");
    expect(r.rows).toEqual([
      {
        tipo: "Equipe",
        de: "Infraestrutura",
        para: "Sistemas",
        transferencias: 1,
        tempo_antes_da_troca: "0d 4h 0m",
        numeros: "2",
      },
      expect.objectContaining({ tipo: "Técnico", de: "Bruno Reis", para: "Ana Souza" }),
    ]);
  });

  it("tempo em Pendente traz o total e a média", async () => {
    const r = await run("tempo-pendente");
    // só o nº 2 esperou (3 h); a média é sobre os 2 solucionados do mês
    expect(r.rows).toEqual([
      expect.objectContaining({
        equipe: "Sistemas",
        com_espera: "0x1",
        total_em_pendente: "0d 0h 0m x 0d 3h 0m",
        media_em_pendente: "0d 0h 0m x 0d 1h 30m",
      }),
    ]);
  });

  it("SLA: percentual sobre todos e só sobre os solucionados", async () => {
    const r = await run("sla-equipe-tecnico");
    expect(r.columns).toEqual([
      "equipe",
      "tecnico",
      "chamados",
      "fora_do_prazo",
      "dentro_do_sla",
      "sla_dos_solucionados",
    ]);
    // nº 2 fora e nº 3 no prazo; o nº 4, em aberto e vencido, só pesa na primeira conta
    expect(r.rows).toEqual([
      expect.objectContaining({ tecnico: "Bruno Reis", dentro_do_sla: "0%" }),
      expect.objectContaining({
        tecnico: "Ana Souza",
        dentro_do_sla: "100% x 50%",
        sla_dos_solucionados: "100% x 50%",
      }),
    ]);
    expect(r.rows[0].sla_dos_solucionados).toBeNull();
    // Ana passa a ter um chamado em aberto e vencido
    const ana = { tecnico: "Ana Souza", equipe: "Sistemas" };
    load(rows.map((x) => (x.numero === 4 ? { ...x, ...ana } : x)));
    try {
      expect((await run("sla-equipe-tecnico")).rows[0]).toMatchObject({
        dentro_do_sla: "100% x 33.3%",
        sla_dos_solucionados: "100% x 50%",
      });
    } finally {
      await new Promise((done) => setTimeout(done, 5));
      load(rows);
    }
  });

  it("parte do total não vira 100% com uma categoria no filtro", async () => {
    const part = async (params: Partial<DashboardParams>) =>
      (await run("top-categorias", params)).rows.map((x) => [x.categoria, x.parte_do_total]);
    // novembro: 2 Cadastro e 1 Rede; outubro: 1 Cadastro
    expect(await part(NOV)).toEqual([
      ["Cadastro", "100% x 66.7%"],
      ["Rede", "33.3%"],
    ]);
    expect(await part({ ...NOV, categoria: "Rede" })).toEqual([["Rede", "33.3%"]]);
    // os demais filtros continuam valendo no total: em Sistemas, 1 Cadastro e 1 Rede
    expect(await part({ ...NOV, categoria: "Rede", equipe: "Sistemas" })).toEqual([
      ["Rede", "50%"],
    ]);
  });

  it("cliente e categoria traz também o total do cliente", async () => {
    const r = await run("cliente-categoria");
    // outubro: 1 Cadastro; novembro: 2 Cadastro e 1 Rede
    expect(r.rows).toEqual([
      {
        cliente: "Hotel Sol",
        categoria: "Cadastro",
        total_do_cliente: "1x3",
        chamados: "1x2",
      },
      { cliente: "Hotel Sol", categoria: "Rede", total_do_cliente: "1x3", chamados: "0x1" },
    ]);
  });

  it("rankings de clientes não contam os sem cliente identificado", async () => {
    const day = (ago: number) =>
      new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10) + " 10:00:00";
    const open = { ...base, abertura: day(3) };
    const done = { ...open, solucao: day(2), status: 5 };
    load([
      { ...open, numero: 901, cliente: "" },
      { ...open, numero: 902, cliente: "" },
      { ...open, numero: 903 },
      { ...done, numero: 904, cliente: "" },
      { ...done, numero: 905, cliente: "" },
      { ...done, numero: 906 },
    ]);
    for (const name of [
      "top-clientes-abertos",
      "top-clientes-categorias",
      "top-clientes-solucionados",
    ]) {
      const r = await run(name, {});
      expect(
        r.rows.map((x) => [x.posicao, x.cliente]),
        name,
      ).toEqual([[1, "Hotel Sol"]]);
    }
    // no restante do painel continuam contando
    expect((await run("backlog", {})).rows[0]).toMatchObject({ em_aberto: 3 });
    load(rows);
  });

  it("clientes: mesmo Top 20 nos quadros, com os sem técnico e sem a própria empresa", async () => {
    const day = (ago: number) =>
      new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10) + " 10:00:00";
    const mk = (numero: number, cliente: string, open = true) => ({
      ...base,
      numero,
      cliente,
      abertura: day(8),
      ...(open ? {} : { solucao: day(1), status: 5 }),
    });
    const main = [
      mk(1, "Acme", false),
      mk(2, "Acme", false),
      mk(3, "Beta"),
      mk(4, "PontesTur"),
      mk(5, "PontesTur"),
      mk(6, "PontesTur"),
      mk(7, "Sem cliente"),
    ];
    // sem técnico: 2 da Beta, 1 interno e propaganda de quem nunca foi atendido
    const outside = [mk(8, "Beta"), mk(9, "Beta"), mk(10, "PontesTur"), mk(11, "Propaganda")];
    load(outside);
    const extra = readDoc<any>("dataset")!.data.tickets;
    load(main);
    const dataset = readDoc<any>("dataset")!.data;
    writeSetting("glpi_api", { url: "https://glpi.exemplo.com", clientField: "company" });
    writeDoc("glpi_outside", { source: "x", tickets: extra }, null);
    const referenceDate = new Date().toISOString();
    writeDoc("dataset", { ...dataset, source: "glpi-api", referenceDate }, null);
    const list = async (id: string, col: string, params = {}) =>
      (await run(id, params)).rows.map((x) => [x.posicao, x.cliente, x[col]]);
    expect(await list("top-clientes-abertos", "em_aberto")).toEqual([
      [1, "Beta", 3],
      [2, "Acme", 0],
    ]);
    expect(await list("top-clientes-abertos", "mais_de_5_dias")).toEqual([
      [1, "Beta", 3],
      [2, "Acme", 0],
    ]);
    expect(await list("top-clientes-categorias", "chamados")).toEqual([
      [1, "Beta", 3],
      [2, "Acme", 2],
    ]);
    expect(await list("top-clientes-solucionados", "solucionados")).toEqual([
      [1, "Beta", 0],
      [2, "Acme", 2],
    ]);
    const total = await run("cliente-categoria", {});
    expect(total.rows.map((x) => [x.cliente, x.total_do_cliente])).toEqual([
      ["Beta", 3],
      ["Acme", 2],
    ]);
    // fora de Clientes nada muda: só os 5 em aberto que têm técnico
    expect((await run("backlog", {})).rows[0]).toMatchObject({ em_aberto: 5 });
    deleteSetting("glpi_api");
    load(rows);
  });

  it("primeiro contato, backlog e mapa de calor", async () => {
    const fcr = await run("primeiro-contato");
    expect(fcr.rows.find((x) => x.categoria === "Cadastro")).toMatchObject({
      taxa_primeiro_contato: "100% x 100%",
    });
    expect(fcr.rows.find((x) => x.categoria === "Rede")).toMatchObject({
      taxa_primeiro_contato: "0%",
    });
    expect((await run("backlog")).rows[0]).toMatchObject({ em_aberto: 1, pendentes: 1 });
    const heat = await run("mapa-de-calor");
    expect(heat.rows).toHaveLength(7);
    expect(heat.rows[1]).toMatchObject({ dia_semana: "Terça", "10h": 1 });
    // sem período, os filtros de equipe continuam valendo
    expect((await run("backlog", { ...NOV, equipe: "Sistemas" })).rows[0]).toMatchObject({
      em_aberto: 0,
    });
  });

  it("origem sem histórico: avisa e não inventa valores", async () => {
    const HISTORY = /^(historico_|interacoes|primeira_resposta)/;
    load(rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !HISTORY.test(k)))));
    expect(ensureLocalDb().has).toEqual({ history: false, replies: false, reopenings: true });
    const r = await run("primeira-resposta-solucao");
    expect(r.rows[0]).toMatchObject({ chamados: "1x2", tempo_nossa_mao: null });
    load(rows);
  });
});

describe("painéis prontos na tela", () => {
  it("todo o período não compara com meses sem dados", async () => {
    const r = await run("primeira-resposta-solucao", {
      inicio: "2026-10-01 00:00:00",
      fim: "2026-12-31 23:59:59",
    });
    expect(r.rows[0]).toMatchObject({ chamados: 3 });
    const meses = await run("abertos-resolvidos-saldo");
    expect(meses.rows.at(-1)).toMatchObject({ mes: "10/2026", abertos: 1, resolvidos: 1 });
  });

  it("avisa quando não há período anterior, só em quem compara", async () => {
    for (const id of ["melhorias", "tendencia-nossa-mao", "sla-equipe-tecnico"]) {
      expect((await run(id, {})).noPrevious, id).toBe(true);
      expect((await run(id)).noPrevious, id).toBe(false);
    }
    for (const id of ["backlog", "ultimos-7-dias", "mapa-de-calor", "top-clientes-abertos"])
      expect((await run(id, {})).noPrevious, id).toBe(false);
  });

  it("nenhuma quantidade é confundida com número de chamado", async () => {
    const { detectTicketColumns } = await import("../../glpi/json-source");
    for (const q of READY_QUERIES)
      for (const params of [NOV, {}]) {
        const found = detectTicketColumns(await runLocalQuery(q.sql, params));
        const allowed = q.view.ticketColumns ?? [];
        expect(
          found.filter((c) => !allowed.includes(c)),
          q.id,
        ).toEqual([]);
      }
  }, 30_000);
});
