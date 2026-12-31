// @vitest-environment node
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Dataset, HistoryTicket } from "../../glpi/types";

const dir = mkdtempSync(path.join(tmpdir(), "painel-sync-"));
process.env.DATA_DIR = dir;
const db = await import("../db.server");
const api = await import("../glpi-api.server");
const sync = await import("../dataset-sync.server");

/** GLPI de mentira: exige as chaves, devolve usuários como número e pagina de 500 em 500. */
const TOTAL = 1203;
let server: Server;
let base = "";
let calls: string[] = [];
let sessions = 0;
let usersAllowed = true;
let trashAllowed = true;
let emailsAllowed = true;
/** Página de chamados (início) que volta vazia, com o total certo. */
let emptyFrom: number | null = null;
let rowsOverride: Record<string, unknown>[] | null = null;
let jsonPayload: unknown = { data: [] };
/** Registros de alterações, respostas e vínculos, na ordem do GLPI. */
let logs: Record<string, unknown>[] = [];
let replies: Record<string, unknown>[] = [];
let links: Record<string, unknown>[] = [];
let historyAllowed = true;
/** Quantas leituras do histórico a conexão ainda derruba. */
let drops = 0;
const row = (id: number) => ({
  1: `Chamado ${id}`,
  2: id,
  3: 4,
  4: "9",
  5: id % 2 ? "7" : ["8", "7"],
  7: "TI > Rede",
  8: "Raiz > Sistemas",
  12: 6,
  14: 1,
  15: "2026-11-03 10:00:00",
  17: "2026-11-03 13:00:00",
  18: "2026-11-03 12:00:00",
  19: "2026-11-03 13:00:00",
  80: "Matriz",
  83: "Sede > 2º andar",
  150: 600,
});
beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    calls.push(req.url!);
    const send = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === "/fonte.json") return send(200, jsonPayload);
    if (url.pathname === "/redireciona/initSession")
      return res.writeHead(302, { location: "http://outro/initSession" }).end();
    if (req.headers["app-token"] !== "APP")
      return send(400, ["ERROR_APP_TOKEN_PARAMETERS_MISSING", "x"]);
    if (url.pathname.endsWith("/initSession")) {
      if (req.headers.authorization !== "user_token USER")
        return send(401, ["ERROR_GLPI_LOGIN_USER_TOKEN", "x"]);
      sessions++;
      return send(200, { session_token: "S" });
    }
    if (req.headers["session-token"] !== "S")
      return send(401, ["ERROR_SESSION_TOKEN_INVALID", "x"]);
    if (url.pathname.endsWith("/killSession")) return (sessions--, send(200, true));
    if (url.pathname.endsWith("/User")) {
      if (!usersAllowed) return send(403, ["ERROR_RIGHT_MISSING", "x"]);
      if (!trashAllowed && url.searchParams.get("is_deleted") === "1")
        return send(500, ["ERROR", "x"]);
      return send(
        200,
        url.searchParams.get("is_deleted") === "1"
          ? [{ id: 8, name: "bruno", firstname: "Bruno", realname: "Reis" }]
          : [
              { id: 7, name: "ana", firstname: "Ana", realname: "Souza" },
              { id: 9, name: "carla" },
            ],
      );
    }
    if (url.pathname.endsWith("/UserEmail") && !emailsAllowed) return send(500, ["ERROR", "x"]);
    if (url.pathname.endsWith("/UserEmail"))
      return send(200, [
        { users_id: 9, email: "carla@antiga.com", is_default: 0 },
        { users_id: 9, email: "Carla@Acme.com.br", is_default: 1 },
      ]);
    const [a, b] = url.searchParams.get("range")!.split("-").map(Number);
    const list = url.pathname.match(/\/(Log|ITILFollowup|Ticket_Ticket)$/)?.[1];
    if (list) {
      if (drops > 0) return (drops--, req.socket.destroy());
      if (!historyAllowed) return send(403, ["ERROR_RIGHT_MISSING", "x"]);
      const ticket = Number(url.pathname.match(/\/Ticket\/(\d+)\//)?.[1] ?? 0);
      const field = url.searchParams.get("searchText[id_search_option]")?.replace(/\D/g, "");
      const found = (list === "Log" ? logs : list === "Ticket_Ticket" ? links : replies).filter(
        (r) =>
          (!ticket || r.items_id === ticket) && (!field || String(r.id_search_option) === field),
      );
      res.setHeader("content-range", `${a}-${b}/${found.length}`);
      return send(206, found.slice(a, b + 1));
    }
    const all = rowsOverride ?? Array.from({ length: TOTAL }, (_, i) => row(i + 1));
    send(206, { totalcount: all.length, data: a === emptyFrom ? [] : all.slice(a, b + 1) });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const settings = (patch = {}) =>
  db.writeSetting(api.API_SETTING, {
    url: `${base}/apirest.php`,
    appToken: "APP",
    userToken: "USER",
    months: 24,
    useGlpiSla: true,
    autoMinutes: 15,
    ...patch,
  });
const ds = () => db.readDoc<Dataset>("dataset")!.data;
const actor = { id: "u1", label: "teste" };
const auto = { id: null, label: "automática" };
beforeEach(() => {
  calls = [];
  usersAllowed = true;
  trashAllowed = true;
  emailsAllowed = true;
  emptyFrom = null;
  rowsOverride = null;
  historyAllowed = true;
  logs = [];
  replies = [];
  links = [];
});

describe("API do GLPI pelo servidor", () => {
  it("carga completa: todas as páginas, nomes no lugar dos números e campos novos", async () => {
    settings();
    const r = await sync.syncDataset("glpi-api", "full", actor);
    expect(r).toEqual({ fetched: TOTAL, total: TOTAL });
    expect(ds().tickets[0]).toMatchObject({
      id: 1,
      technician: "Ana Souza",
      requester: "carla",
      priority: "Alta",
      type: "Incidente",
      location: "2º andar",
      team: "Sistemas",
      category: "TI > Rede",
      dueAt: "2026-11-03T15:00:00.000Z",
      solutionHours: 3,
      firstResponseMin: 10,
    });
    // usuário na lixeira continua com nome
    expect(ds().tickets[1].technician).toBe("Bruno Reis");
    expect(sessions).toBe(0);
    expect(api.apiProgress).toBeNull();
  });

  it("incremental: busca só os alterados e mescla", async () => {
    rowsOverride = [{ ...row(1), 1: "Título novo" }, row(5000)];
    const r = await sync.refreshDataset(actor, true);
    expect(r).toEqual({ fetched: 2, total: TOTAL + 1 });
    expect(ds().tickets.find((t) => t.id === 1)!.title).toBe("Título novo");
    expect(decodeURIComponent(calls.find((c) => c.includes("/search/"))!)).toContain(
      "criteria[0][field]=19",
    );
  });

  it("sem permissão para usuários, identifica pelo número", async () => {
    usersAllowed = false;
    rowsOverride = [row(1)];
    await sync.syncDataset("glpi-api", "full", actor);
    expect(ds().tickets[0].technician).toBe("Usuário 7");
  });

  it("falhas explicam o motivo e não apagam os chamados", async () => {
    const before = ds().tickets.length;
    settings({ appToken: "" });
    await expect(sync.syncDataset("glpi-api", "full", actor)).rejects.toThrow(/exige o App-Token/);
    settings({ userToken: "errado" });
    await expect(sync.syncDataset("glpi-api", "full", actor)).rejects.toThrow(/usuário incorreto/);
    settings();
    rowsOverride = [];
    await expect(sync.syncDataset("glpi-api", "full", actor)).rejects.toThrow(/Nenhum chamado/);
    settings({ url: `${base}/redireciona` });
    await expect(sync.syncDataset("glpi-api", "full", actor)).rejects.toThrow(/redireciona/);
    expect(ds().tickets).toHaveLength(before);
    expect(api.readApiState().lastStatus).toBe("error");
    expect(sessions).toBe(0);
  });

  it("pedidos simultâneos usam a mesma carga; automática respeita o intervalo", async () => {
    settings();
    await Promise.all([1, 2, 3].map(() => sync.syncDataset("glpi-api", "full", actor)));
    expect(calls.filter((c) => c.includes("initSession"))).toHaveLength(1);
    expect(await sync.autoSyncIfDue()).toMatch(/intervalo/);
    expect(await sync.autoSyncIfDue(new Date(Date.now() + 16 * 60_000))).toMatch(/incremental/);
    // a cada minuto: relê só os chamados, sem baixar de novo a lista de usuários
    settings({ autoMinutes: 1 });
    calls = [];
    expect(await sync.autoSyncIfDue(new Date(Date.now() + 10_000))).toMatch(/intervalo/);
    expect(await sync.autoSyncIfDue(new Date(Date.now() + 60_000))).toMatch(/incremental/);
    expect(calls.some((c) => c.includes("/search/"))).toBe(true);
    expect(calls.some((c) => c.includes("/User"))).toBe(false);
    // uma vez por dia, carga completa
    expect(await sync.autoSyncIfDue(new Date(Date.now() + 25 * 3_600_000))).toMatch(/full/);
  });

  it("completa diária com falha: segue na incremental e só repete depois de 1 hora", async () => {
    settings({ autoMinutes: 1 });
    await sync.syncDataset("glpi-api", "full", actor);
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const state = { lastRunAt: old, lastFullAt: old, lastFullAttemptAt: old };
    db.writeSetting(api.API_STATE, { ...api.readApiState(), ...state });
    // sem nenhum chamado visível, a completa falha e a incremental continua valendo
    rowsOverride = [];
    await expect(sync.autoSyncIfDue()).rejects.toThrow(/Nenhum chamado/);
    const attempt = api.readApiState().lastFullAttemptAt!;
    expect(attempt > old).toBe(true);
    expect(api.readApiState().lastFullAt).toBe(old);
    const after = (min: number) => new Date(new Date(attempt).getTime() + min * 60_000);
    expect(await sync.autoSyncIfDue(after(2))).toMatch(/incremental/);
    expect(await sync.autoSyncIfDue(after(59))).toMatch(/incremental/);
    expect(api.readApiState()).toMatchObject({ lastFullAt: old, lastFullAttemptAt: attempt });
    expect(ds().tickets).toHaveLength(TOTAL);
    rowsOverride = null;
    expect(await sync.autoSyncIfDue(after(61))).toMatch(/full/);
    expect(api.readApiState().lastFullAt! > old).toBe(true);
  });
});

describe("carga incompleta não substitui os chamados", () => {
  const roster = [
    { name: "Ana Souza", team: "Sistemas" },
    { name: "Bruno Reis", team: "Infraestrutura" },
  ];
  /** A carga é recusada pelo motivo dado, e o conjunto continua igual. */
  const refused = async (reason: RegExp, mode: "full" | "incremental" = "full", who = actor) => {
    const before = db.readDocText("dataset")!.json;
    await expect(sync.syncDataset("glpi-api", mode, who as typeof actor)).rejects.toThrow(reason);
    expect(db.readDocText("dataset")!.json).toBe(before);
    expect(api.readApiState().lastStatus).toBe("error");
    expect(api.readApiState().lastMessage).toContain("anteriores foram mantidos");
    expect(sessions).toBe(0);
  };

  it("sem os usuários ou os e-mails de que a configuração depende", async () => {
    settings({ roster, clientField: "company" });
    await sync.syncDataset("glpi-api", "full", actor);
    expect(ds().tickets).toHaveLength(TOTAL);
    usersAllowed = false;
    await refused(/ler os usuários no GLPI: o usuário da API não tem permissão/);
    usersAllowed = true;
    trashAllowed = false;
    await refused(/ler os usuários/);
    trashAllowed = true;
    emailsAllowed = false;
    await refused(/ler os e-mails/);
  });

  it("página vazia no meio, na completa e na incremental", async () => {
    settings();
    await sync.syncDataset("glpi-api", "full", actor);
    emptyFrom = 500;
    await refused(/incompleta: 500 de 1203/);
    await refused(/incompleta: 500 de 1203/, "incremental");
  });

  it("lista de técnicos que não casa com ninguém", async () => {
    settings();
    await sync.syncDataset("glpi-api", "full", actor);
    settings({ roster: [{ name: "Fulano", team: "Sistemas" }] });
    await refused(/nenhum é de um técnico da lista/);
    // um nome certo e um errado: carrega e avisa
    settings({ roster: [...roster, { name: "Fulano", team: "Sistemas" }] });
    await sync.syncDataset("glpi-api", "full", actor);
    expect(api.readApiState().lastMessage).toContain("Não achei no GLPI: Fulano.");
  });

  it("queda brusca: a automática recusa e avisa; o administrador pode aceitar", async () => {
    settings();
    await sync.syncDataset("glpi-api", "full", actor);
    rowsOverride = Array.from({ length: 900 }, (_, i) => row(i + 1));
    await refused(/só 900 chamados, contra 1203/, "full", auto as never);
    // a incremental segue funcionando sem esconder o motivo
    rowsOverride = [row(1)];
    await sync.syncDataset("glpi-api", "incremental", auto);
    expect(api.readApiState()).toMatchObject({ lastStatus: "ok" });
    expect(api.readApiState().fullError).toMatch(/só 900/);
    // queda pequena é normal
    rowsOverride = Array.from({ length: 1100 }, (_, i) => row(i + 1));
    await sync.syncDataset("glpi-api", "full", auto);
    expect(api.readApiState().fullError).toBeNull();
    rowsOverride = [row(1)];
    await sync.syncDataset("glpi-api", "full", actor);
    expect(ds().tickets).toHaveLength(1);
  });
});

describe("histórico pela API do GLPI", () => {
  let logId = 0;
  const log = (ticket: number, option: number, time: string, value: string, removed = false) => ({
    id: ++logId,
    items_id: ticket,
    id_search_option: option,
    linked_action: removed ? 16 : option === 12 ? 0 : 15,
    date_mod: `2026-11-03 ${time}`,
    old_value: removed ? value : "",
    new_value: removed ? "" : value,
  });
  const reply = (ticket: number, time: string, author: number, isPrivate = 0) => ({
    items_id: ticket,
    date: `2026-11-03 ${time}`,
    users_id: author,
    is_private: isPrivate,
    content: "texto sigiloso",
  });
  const find = (id: number) => ds().tickets.find((t) => t.id === id)! as HistoryTicket;
  const historyCalls = () => calls.filter((c) => /\/(Log|ITILFollowup)\?/.test(c));
  const sample = () => {
    logs = [
      log(1, 8, "10:00:00", "Suporte (19)"),
      log(1, 5, "10:00:00", "Souza Ana (7)"),
      log(1, 12, "10:30:00", "4"),
      log(1, 8, "11:00:00", "Suporte (19)", true),
      log(1, 8, "11:00:00", "TI > Sistemas (24)"),
      log(1, 12, "11:30:00", "2"),
      log(1, 12, "12:00:00", "5"),
      log(1, 12, "12:10:00", "2"),
      log(1, 12, "13:00:00", "5"),
      log(2, 12, "13:00:00", "5"),
    ];
    replies = [
      reply(1, "10:05:00", 9),
      reply(1, "10:10:00", 7, 1),
      reply(1, "10:20:00", 7),
      reply(2, "10:20:00", 9),
    ];
    links = [{ id: 1, tickets_id_1: 2, tickets_id_2: 1 }];
  };
  const checkSample = () => {
    expect(find(1)).toMatchObject({
      reopened: true,
      pendingHours: 1,
      replies: 2,
      linked: false,
      // a primeira do técnico: nem a do solicitante, nem a privada
      firstReplyAt: "2026-11-03T13:20:00.000Z",
    });
    expect(find(1).hops).toEqual([
      {
        kind: "Equipe",
        from: "Suporte",
        to: "Sistemas",
        at: "2026-11-03T14:00:00.000Z",
        hours: 1,
      },
    ]);
    expect(find(2)).toMatchObject({
      reopened: false,
      pendingHours: 0,
      replies: 1,
      firstReplyAt: null,
      linked: true,
      hops: [],
    });
  };

  it("carga grande lê as listas inteiras; a seguinte não relê o que não mudou", async () => {
    settings();
    db.deleteDoc("glpi_history");
    sample();
    await sync.syncDataset("glpi-api", "full", actor);
    checkSample();
    expect(calls.some((c) => c.includes("/Ticket/1/Log"))).toBe(false);
    // os textos das respostas não ficam guardados
    expect(db.readDocText("glpi_history")!.json).not.toContain("sigiloso");
    calls = [];
    await sync.syncDataset("glpi-api", "full", actor);
    expect(historyCalls()).toEqual([]);
    checkSample();
  });

  it("conexão derrubada no meio: tenta de novo e completa", async () => {
    db.deleteDoc("glpi_history");
    sample();
    drops = 2;
    await sync.syncDataset("glpi-api", "full", actor);
    expect(drops).toBe(0);
    expect(api.readApiState().lastMessage).not.toContain("Histórico não lido");
    checkSample();
  });

  it("incremental relê só o chamado alterado", async () => {
    sample();
    logs.push(log(3, 12, "10:00:00", "4"), log(3, 12, "12:00:00", "5"));
    rowsOverride = [row(1), { ...row(3), 19: "2026-11-03 14:00:00" }];
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(historyCalls().every((c) => c.includes("/Ticket/3/"))).toBe(true);
    expect(historyCalls()).toHaveLength(2);
    expect(find(3).pendingHours).toBe(2);
    checkSample();
  });

  it("poucos chamados: lê um a um, com o mesmo resultado", async () => {
    db.deleteDoc("glpi_history");
    sample();
    rowsOverride = [row(1), row(2), { ...row(3), 38: ["4", "2"] }];
    await sync.syncDataset("glpi-api", "full", actor);
    expect(calls.some((c) => c.includes("/Ticket/1/Log"))).toBe(true);
    checkSample();
    // solução recusada também conta como reabertura
    expect(find(3).reopened).toBe(true);
  });

  it("sem permissão para o histórico, os chamados continuam e a leitura não se repete", async () => {
    db.deleteDoc("glpi_history");
    historyAllowed = false;
    await sync.syncDataset("glpi-api", "full", actor);
    expect(ds().tickets).toHaveLength(TOTAL);
    expect(find(1).pendingHours).toBeUndefined();
    expect(api.readApiState()).toMatchObject({ lastStatus: "ok" });
    expect(api.readApiState().lastMessage).toContain("Histórico não lido");
    calls = [];
    rowsOverride = [];
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(historyCalls()).toEqual([]);
  });

  it("cliente: entidade, solicitante ou empresa; a mudança refaz a carga", async () => {
    const clients = () => ds().tickets.map((t) => t.client);
    rowsOverride = [
      row(1),
      { ...row(2), 4: null, 34: "joao@beta.com" },
      { ...row(3), 4: null, 34: "maria@gmail.com" },
    ];
    settings();
    await sync.syncDataset("glpi-api", "full", actor);
    expect(clients()).toEqual(["Matriz", "Matriz", "Matriz"]);
    // aberto por e-mail, sem conta no GLPI
    expect(ds().tickets[1].requester).toBe("joao@beta.com");
    settings({ clientField: "requester" });
    calls = [];
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(clients()).toEqual(["carla", "joao@beta.com", "maria@gmail.com"]);
    // completa nos chamados, sem reler o histórico
    expect(decodeURIComponent(calls.find((c) => c.includes("/search/"))!)).toContain(
      "criteria[0][field]=15",
    );
    expect(historyCalls()).toEqual([]);
    settings({ clientField: "company" });
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(clients()).toEqual(["Acme", "Beta", "maria@gmail.com"]);
    // nome corrigido pelo administrador: refaz a carga sozinho
    settings({ clientField: "company", companies: [{ domain: "beta.com", name: "Beta Hotéis" }] });
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(clients()).toEqual(["Acme", "Beta Hotéis", "maria@gmail.com"]);
    settings();
  });

  it("lista de técnicos: só eles aparecem, na equipe definida, e a mudança refaz a carga", async () => {
    settings();
    await sync.syncDataset("glpi-api", "full", actor);
    const kept = ds().tickets[1].technician;
    const people = new Set(ds().tickets.map((t) => t.technician));
    expect(people.size).toBeGreaterThan(1);
    settings({ roster: [{ name: kept.toUpperCase(), team: "Inovação" }] });
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(new Set(ds().tickets.map((t) => `${t.technician}|${t.team}`))).toEqual(
      new Set([`${kept}|Inovação`]),
    );
    expect(ds().tickets.every((t) => t.id % 2 === 0)).toBe(true);
    expect(api.readApiState().lastMessage).toContain("de técnicos que não estão na lista");
    // sem a lista, todos voltam
    settings();
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(new Set(ds().tickets.map((t) => t.technician))).toEqual(people);
  });

  it("sem técnico fica fora e entra quando alguém é atribuído", async () => {
    rowsOverride = [row(1), { ...row(2), 5: null }];
    await sync.syncDataset("glpi-api", "full", actor);
    expect(ds().tickets.map((t) => t.id)).toEqual([1]);
    expect(api.readApiState().lastMessage).toContain("1 sem técnico");
    // guardado à parte, só para as análises de clientes
    const outside = () => db.readDoc<any>("glpi_outside")!.data.tickets.map((t: any) => t.id);
    expect(outside()).toEqual([2]);
    rowsOverride = [
      { ...row(1), 5: null },
      { ...row(2), 5: "7" },
    ];
    await sync.syncDataset("glpi-api", "incremental", actor);
    expect(ds().tickets.map((t) => t.id)).toEqual([2]);
    expect(outside()).toEqual([1]);
  });
});

describe("registro de auditoria das cargas", () => {
  it("automáticas entram no máximo a cada 5 minutos; as manuais, sempre", () => {
    const count = () =>
      (
        db.getDb().prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'x'").get() as {
          n: number;
        }
      ).n;
    db.auditSync(null, "auto", "x", null, {});
    db.auditSync(null, "auto", "x", null, {});
    expect(count()).toBe(1);
    db.auditSync("u1", "Ana", "x", null, {});
    db.auditSync("u1", "Ana", "x", null, {});
    expect(count()).toBe(3);
  });
});

describe("chamados pelo PowerDash", () => {
  it("carrega, atualiza sozinho e não troca pela vazia", async () => {
    db.writeDoc(
      "json_sources",
      { items: [{ id: "s", name: "Chamados", url: `${base}/fonte.json` }] },
      null,
    );
    db.writeSetting(sync.JSON_DATASET_SETTING, { sourceId: "s", autoMinutes: 15 });
    jsonPayload = {
      name: "x",
      data: Array.from({ length: 1500 }, (_, i) => ({
        numero: i + 1,
        abertura: "2026-11-03 10:00:00",
        prioridade: "3",
        tecnico: "Ana",
      })),
    };
    await sync.syncDataset("json", "full", actor);
    expect(ds()).toMatchObject({ source: "json", label: "Chamados" });
    expect(ds().tickets).toHaveLength(1500);
    expect(ds().tickets[0].priority).toBe("Média");
    // a origem em uso continua sendo a do PowerDash, mesmo com a API ligada
    expect(await sync.autoSyncIfDue(new Date(Date.now() + 16 * 60_000))).toMatch(/^json/);
    jsonPayload = { data: [] };
    await expect(sync.refreshDataset(actor, true)).rejects.toThrow();
    expect(ds().tickets).toHaveLength(1500);
  });
});
