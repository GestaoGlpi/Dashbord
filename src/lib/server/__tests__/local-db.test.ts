// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMPTY_FILTERS, type HistoryTicket, type Ticket } from "../../glpi/types";

const dir = mkdtempSync(path.join(tmpdir(), "painel-local-"));
process.env.DATA_DIR = dir;
const { writeDoc, writeSetting } = await import("../db.server");
const { ensureLocalDb, runLocalQuery, TIME_MODE_SETTING } = await import("../local-db.server");
const { QUERY_TEMPLATES } = await import("../../glpi/local-sql");
const { LOCAL_COLUMNS } = await import("../../glpi/local-table");
const { filterTickets, previousPeriodFilters } = await import("../../glpi/metrics");
const { paramsFromFilters } = await import("../../glpi/sql-params");

const t = (
  id: number,
  day: string,
  technician: string,
  extra?: Partial<HistoryTicket>,
): Ticket => ({
  id,
  title: `Chamado ${id}`,
  openedAt: `${day}T13:00:00.000Z`,
  firstResponseMin: 30,
  solutionHours: 2,
  status: "Solucionado",
  team: "Sistemas",
  technician,
  category: "ERP",
  client: "Matriz",
  priority: "Alta",
  ...extra,
});
const save = (tickets: Ticket[]) =>
  writeDoc(
    "dataset",
    {
      source: "json",
      referenceDate: "2026-12-10T12:00:00Z",
      syncedAt: "2026-12-10T12:00:00Z",
      tickets,
    },
    null,
  );
const NOV = { inicio: "2026-11-01 00:00:00", fim: "2026-11-30 23:59:59" };

beforeAll(() =>
  save([
    t(1, "2026-10-05", "Ana", { extra: { custo: 10.5 } }),
    t(2, "2026-11-03", "Ana"),
    t(3, "2026-11-04", "Bruno", { priority: "Baixa", solutionHours: null, status: "Em aberto" }),
    t(4, "2026-11-05", "Ana", { solutionHours: 6 }),
  ]),
);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("Central de consultas: cópia local", () => {
  it("todas as colunas documentadas existem e as datas saem no horário de Brasília", async () => {
    const r = await runLocalQuery("SELECT * FROM chamados WHERE id = 2");
    expect(r.columns).toEqual([...LOCAL_COLUMNS.map((c) => c.name), "custo"]);
    expect(r.rows[0]).toMatchObject({
      abertura: "2026-11-03 10:00:00",
      solucao: "2026-11-03 12:00:00",
      mes: "2026-11",
      hora: 10,
      dia_semana: "Terça",
      prioridade_num: 4,
    });
    expect(ensureLocalDb()).toMatchObject({ tickets: 4, extras: ["custo"] });
  });

  it("chamados_filtrados segue os filtros; chamados_anterior, o período anterior", async () => {
    const n = async (table: string, params: object) =>
      (await runLocalQuery(`SELECT COUNT(*) AS n FROM ${table}`, params)).rows[0].n;
    expect(await n("chamados_filtrados", {})).toBe(4);
    expect(await n("chamados_filtrados", NOV)).toBe(3);
    expect(await n("chamados_filtrados", { ...NOV, tecnico: "Ana" })).toBe(2);
    expect(await n("chamados_filtrados", { ...NOV, prioridade: "Baixa" })).toBe(1);
    expect(await n("chamados_anterior", NOV)).toBe(1);
    expect(await n("chamados_anterior", {})).toBe(0);
    const v = await runLocalQuery("SELECT {tecnico} AS t", { tecnico: "x' OR 1=1 --" });
    expect(v.rows[0].t).toBe("x' OR 1=1 --");
  });

  it("funções auxiliares e modelos prontos", async () => {
    const r = await runLocalQuery(
      `SELECT duracao(9600) AS d, comparar(42, 15) AS c, comparar_tempo(NULL, 60) AS ct,
              DATE_FORMAT(abertura, '%m/%Y') AS m, YEAR(abertura) AS y,
              DATEDIFF('2026-11-10', abertura) AS dias, IF(id = 2, 'sim', 'não') AS i
         FROM chamados WHERE id = 2`,
      NOV,
    );
    expect(r.rows[0]).toEqual({
      d: "0d 2h 40m",
      c: "42x15",
      ct: "0d 0h 1m",
      m: "11/2026",
      y: 2026,
      dias: 7,
      i: "sim",
    });
    // sem período escolhido não há com o que comparar
    const semPeriodo = await runLocalQuery("SELECT comparar(42, 15) AS c");
    expect(semPeriodo.rows[0]).toEqual({ c: 15 });
    for (const q of QUERY_TEMPLATES) {
      const x = await runLocalQuery(q.sql, NOV);
      expect(x.rows.length, q.name).toBeGreaterThan(0);
    }
    const tec = await runLocalQuery(QUERY_TEMPLATES[0].sql, NOV);
    expect(tec.rows[0]).toMatchObject({
      tecnico: "Ana",
      chamados: "1x2",
      resolucao: "0d 2h 0m x 0d 4h 0m",
    });
  });

  it("cada resultado diz como os tempos foram contados", async () => {
    const note = async (sql: string) => (await runLocalQuery(sql, NOV)).timeNote;
    const ruled = "SELECT AVG(horas_resposta) AS r FROM chamados_filtrados";
    expect(await note(ruled)).toContain("PowerDash");
    expect(await note("SELECT AVG(horas_solucao) AS h FROM chamados_filtrados")).toBe(
      "Tempos em horas corridas.",
    );
    expect(await note("SELECT COUNT(*) AS n FROM chamados_filtrados")).toBeNull();
    expect(
      await note("SELECT AVG(horas_atendimento) AS a, AVG(horas_pendente) AS p FROM chamados"),
    ).toMatch(/PowerDash.*Pendente é em horas corridas\.$/);
    try {
      writeSetting(TIME_MODE_SETTING, "uteis");
      expect(await note(ruled)).toBe("Tempos sem as horas de sábado e domingo.");
      writeSetting(TIME_MODE_SETTING, "corridas");
      expect(await note(ruled)).toBe("Tempos em horas corridas.");
    } finally {
      writeSetting(TIME_MODE_SETTING, "powerdash");
    }
  });
  it("não alcança contas nem altera dados", async () => {
    for (const sql of [
      "SELECT * FROM users",
      "SELECT * FROM documents",
      "DELETE FROM chamados",
      `ATTACH '${dir}/app.db' AS x`,
      // aspas dentro de comentário não podem esconder um comando
      `/*'*/ATTACH '${dir}/app.db' AS x --'*/ SELECT 1`,
      `SELECT 1 /*'*/; DELETE FROM chamados --'`,
      "SELECT 1; SELECT 2",
      "WITH x AS (SELECT 1) INSERT INTO chamados (id) SELECT 1",
      "PRAGMA database_list",
      "SELECT load_extension('x')",
    ])
      await expect(runLocalQuery(sql), sql).rejects.toThrow();
    // palavras entre aspas não são bloqueadas
    expect((await runLocalQuery("SELECT 'delete; drop' AS x")).rows[0].x).toBe("delete; drop");
    await expect(runLocalQuery("SELECT * FROM glpi_tickets")).rejects.toThrow(
      /tabela é “chamados”/,
    );
  });

  it("consulta sem fim é encerrada e o painel continua respondendo", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 100);
    await expect(
      runLocalQuery(
        "WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM x) SELECT COUNT(*) FROM x",
      ),
    ).rejects.toThrow(/interrompida/);
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(50);
    expect((await runLocalQuery("SELECT COUNT(*) AS n FROM chamados")).rows[0].n).toBe(4);
  }, 25_000);

  it("refaz a cópia quando os chamados mudam", async () => {
    await new Promise((r) => setTimeout(r, 5));
    save([t(9, "2026-11-03", "Ana")]);
    expect((await runLocalQuery("SELECT id FROM chamados")).rows).toEqual([{ id: 9 }]);
  });

  it("meses alternados: mesmos chamados dos indicadores, agora e no período anterior", async () => {
    await new Promise((r) => setTimeout(r, 5));
    const months = ["05", "06", "07", "08", "09", "10", "11", "12"];
    const tickets = months.map((m, i) => t(i + 1, `2026-${m}-10`, "Ana"));
    save(tickets);
    const ids = async (table: string, params: object) =>
      (await runLocalQuery(`SELECT id FROM ${table} ORDER BY id`, params)).rows.map((r) => r.id);
    for (const chosen of [["2026-11", "2026-09"], ["2026-10", "2026-11"], ["2026-11"]]) {
      const f = { ...EMPTY_FILTERS, months: chosen };
      const params = paramsFromFilters(f, []);
      const expected = (x: typeof f) => filterTickets(tickets, x).map((k) => k.id);
      expect(await ids("chamados_filtrados", params)).toEqual(expected(f));
      expect(await ids("chamados_anterior", params)).toEqual(expected(previousPeriodFilters(f)!));
    }
    // setembro e novembro, contra julho e agosto
    const p = paramsFromFilters({ ...EMPTY_FILTERS, months: ["2026-09", "2026-11"] }, []);
    expect(await ids("chamados_filtrados", p)).toEqual([5, 7]);
    expect(await ids("chamados_anterior", p)).toEqual([3, 4]);
  });

  it("mês em andamento: o anterior vai só até o dia da última carga, com aviso", async () => {
    await new Promise((r) => setTimeout(r, 5));
    // última carga em 10/12
    save([t(1, "2026-11-10", "Ana"), t(2, "2026-11-11", "Ana"), t(3, "2026-12-05", "Ana")]);
    const run = (months: string[], sql = "SELECT id FROM chamados_anterior ORDER BY id") =>
      runLocalQuery(sql, paramsFromFilters({ ...EMPTY_FILTERS, months }, []));
    const dec = await run(["2026-12"]);
    expect(dec.rows.map((r) => r.id)).toEqual([1]);
    expect(dec.partialNote).toContain("comparado só com 01/11/2026 a 10/11/2026");
    expect((await run(["2026-12"], "SELECT id FROM chamados_filtrados")).partialNote).toBeNull();
    const range = await runLocalQuery("SELECT id FROM chamados_anterior", {
      inicio: "2026-12-01 00:00:00",
      fim: "2026-12-31 23:59:59",
    });
    expect(range.rows.map((r) => r.id)).toEqual([1]);
    save([t(1, "2026-10-20", "Ana"), t(2, "2026-11-11", "Ana")]);
    const nov = await run(["2026-11"]);
    expect(nov.rows.map((r) => r.id)).toEqual([1]);
    expect(nov.partialNote).toBeNull();
  });

  it("na nossa mão: sem fim de semana, a espera também vai sem ele", async () => {
    await new Promise((r) => setTimeout(r, 5));
    // sexta 06/11 10:00 → terça 10/11 10:00, pendente de sexta 16:00 a segunda 10:00
    const wait = { solutionHours: 96, pendingHours: 66 };
    save([
      t(1, "2026-11-06", "Ana", { ...wait, pendingWeekdayHours: 18 }),
      // guardado antes de o dado existir: mantém a conta anterior
      t(2, "2026-11-06", "Ana", wait),
      t(3, "2026-11-06", "Ana", { solutionHours: 96 }),
    ]);
    const sql = "SELECT horas_pendente AS p, horas_nossa_mao AS h FROM chamados ORDER BY id";
    const hours = async () => (await runLocalQuery(sql)).rows.map((r) => r.h);
    try {
      writeSetting(TIME_MODE_SETTING, "uteis");
      expect(await hours()).toEqual([30, 0, null]);
      const r = await runLocalQuery(sql);
      expect(r.rows[0].p).toBe(66);
      expect(r.timeNote).toMatch(/não inclui sábado e domingo\.$/);
      writeSetting(TIME_MODE_SETTING, "corridas");
      expect(await hours()).toEqual([30, 30, null]);
    } finally {
      writeSetting(TIME_MODE_SETTING, "powerdash");
    }
    // a query desconta 54,9 h das 96 h; menos 66 h de espera, não passa de zero
    expect(await hours()).toEqual([0, 0, null]);
  });

  it("pedidos iguais ao mesmo tempo usam um só processo; erro não fica guardado", async () => {
    const sql = "SELECT COUNT(*) AS n, 'juntos' AS x FROM chamados";
    const [a, b] = await Promise.all([runLocalQuery(sql), runLocalQuery(sql)]);
    expect(b).toBe(a);
    const fail = () => runLocalQuery("SELECT nada FROM chamados").catch((e: Error) => e);
    const [x, y] = await Promise.all([fail(), fail()]);
    expect(x).toBeInstanceOf(Error);
    expect(y).toBe(x);
    expect(await fail()).not.toBe(x);
  });

  it("consulta iniciada antes de refazer a cópia não responde depois", async () => {
    const sql = "SELECT AVG(horas_atendimento) AS antes FROM chamados";
    try {
      const before = runLocalQuery(sql);
      // a cópia é refeita com a consulta ainda em andamento
      writeSetting(TIME_MODE_SETTING, "uteis");
      ensureLocalDb();
      expect((await before).timeNote).toContain("PowerDash");
      expect((await runLocalQuery(sql)).timeNote).toBe("Tempos sem as horas de sábado e domingo.");
    } finally {
      writeSetting(TIME_MODE_SETTING, "powerdash");
    }
  });
});
