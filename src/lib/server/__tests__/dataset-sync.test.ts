// @vitest-environment node
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Dataset } from "../../glpi/types";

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
let rowsOverride: Record<string, unknown>[] | null = null;
let jsonPayload: unknown = { data: [] };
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
    const [a, b] = url.searchParams.get("range")!.split("-").map(Number);
    const all = rowsOverride ?? Array.from({ length: TOTAL }, (_, i) => row(i + 1));
    send(206, { totalcount: all.length, data: all.slice(a, b + 1) });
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
const actor = { id: null, label: "teste" };
beforeEach(() => {
  calls = [];
  usersAllowed = true;
  rowsOverride = null;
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
      category: "Rede",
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
