// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newAlertRule } from "../../glpi/alerts";

const dir = mkdtempSync(path.join(tmpdir(), "painel-test-"));
process.env.DATA_DIR = dir;
process.env.ALLOWED_EMAIL_DOMAINS = "pontestur.com.br, @exemplo.com";

const { getDb, readDoc, writeDoc, audit } = await import("../db.server");
const {
  hashPassword,
  verifyPassword,
  createOneTimeToken,
  consumeOneTimeToken,
  takeAttempt,
  clearFailures,
} = await import("../auth.server");
const { isAllowedEmail } = await import("../config.server");
const { processAlerts, runJobs } = await import("../jobs.server");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("servidor", () => {
  it("restringe o domínio do e-mail", () => {
    expect(isAllowedEmail("gustavo.costa@pontestur.com.br")).toBe(true);
    expect(isAllowedEmail("Gustavo.Costa@PONTESTUR.COM.BR")).toBe(true);
    expect(isAllowedEmail("alguem@exemplo.com")).toBe(true);
    expect(isAllowedEmail("alguem@gmail.com")).toBe(false);
    expect(isAllowedEmail("x@pontestur.com.br.evil.com")).toBe(false);
    expect(isAllowedEmail("pontestur.com.br")).toBe(false);
  });
  it("hash de senha com scrypt", async () => {
    const h = await hashPassword("senha-forte-123");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("senha-forte-123", h)).toBe(true);
    expect(await verifyPassword("errada", h)).toBe(false);
    expect(await hashPassword("senha-forte-123")).not.toBe(h);
  });
  it("migrações, documentos e auditoria", () => {
    const db = getDb();
    writeDoc("panels", { panels: [{ id: "p1" }] }, null);
    expect(readDoc<{ panels: { id: string }[] }>("panels")?.data.panels[0].id).toBe("p1");
    audit(null, "teste", "login");
    expect((db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as { n: number }).n).toBe(1);
  });
  it("tokens de uso único", () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES ('u1', 'a@pontestur.com.br', 'A', 'x', 'admin', 0, ?)",
    ).run(new Date().toISOString());
    const t = createOneTimeToken("u1", "verify", 1);
    expect(consumeOneTimeToken(t, "reset")).toBeNull();
    expect(consumeOneTimeToken(t, "verify")).toBe("u1");
    expect(consumeOneTimeToken(t, "verify")).toBeNull();
    const old = createOneTimeToken("u1", "reset", -1);
    expect(consumeOneTimeToken(old, "reset")).toBeNull();
  });
});

describe("segurança", () => {
  it("limita as tentativas e libera depois do sucesso", () => {
    for (let i = 0; i < 8; i++) takeAttempt("login:a");
    expect(() => takeAttempt("login:a")).toThrow(/Muitas tentativas/);
    expect(() => takeAttempt("login:b")).not.toThrow();
    clearFailures("login:a");
    expect(() => takeAttempt("login:a")).not.toThrow();
  });
  it("não envia o endereço (com token) das fontes JSON a quem só visualiza", async () => {
    const { panelsForViewer, findAccessibleWidget } = await import("../widgets.server");
    const doc = {
      panels: [
        {
          id: "seg",
          name: "P",
          widgets: [
            { id: "j", kind: "json", url: "https://x.example/?token=SEGREDO", chart: "bar" },
            { id: "s", kind: "sql", sql: "SELECT 1" },
          ],
        },
      ],
    };
    writeDoc("panels", doc, null);
    const seen = panelsForViewer(readDoc("panels")!.data) as typeof doc;
    expect(JSON.stringify(seen)).not.toContain("SEGREDO");
    expect(seen.panels[0].widgets[0]).toMatchObject({ id: "j", kind: "json", chart: "bar" });
    expect(seen.panels[0].widgets[1]).toEqual(doc.panels[0].widgets[1]);
    // no servidor, o gráfico continua com o endereço completo
    const viewer = { id: "v", email: "", name: "", role: "viewer" as const, label: "" };
    expect(findAccessibleWidget(viewer, "seg", "j")).toMatchObject({
      url: "https://x.example/?token=SEGREDO",
    });
  });
  it("interrompe respostas JSON maiores que o limite", async () => {
    const { createServer } = await import("node:http");
    const { fetchJsonTable } = await import("../json-fetch.server");
    const server = createServer((_, res) => {
      res.write('{"data":[{"nome":"São Paulo","total":3}');
      if (_.url === "/grande")
        for (let i = 0; i < 50; i++) res.write(`,{"nome":"${"x".repeat(1000)}"}`);
      res.end("]}");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const ok = await fetchJsonTable(`${base}/`, undefined, { maxBytes: 10_000 });
    expect(ok.rows[0]).toMatchObject({ nome: "São Paulo" });
    await expect(fetchJsonTable(`${base}/grande`, undefined, { maxBytes: 10_000 })).rejects.toThrow(
      /Resposta maior/,
    );
    server.close();
  });
});

describe("cobranças", () => {
  it("registra e devolve a última cobrança de cada chamado", async () => {
    const { recordCharges, listRecentCharges } = await import("../charges.server");
    const actor = { id: "u1", label: "Gustavo" };
    recordCharges(actor, "copy", [{ ticketId: 10, technician: "Ana" }], "2026-12-01T10:00:00.000Z");
    recordCharges(
      actor,
      "webhook",
      [{ ticketId: 10 }, { ticketId: 11 }],
      "2026-12-02T10:00:00.000Z",
    );
    const list = listRecentCharges(new Date("2026-12-03T00:00:00Z").getTime());
    const t10 = list.find((r) => r.ticketId === 10)!;
    expect(t10).toMatchObject({
      at: "2026-12-02T10:00:00.000Z",
      channel: "webhook",
      count: 2,
      by: "Gustavo",
    });
    expect(list.find((r) => r.ticketId === 11)?.count).toBe(1);
    const { listTechnicianCharges } = await import("../charges.server");
    expect(listTechnicianCharges("Ana").map((r) => [r.ticketId, r.channel])).toEqual([
      [10, "copy"],
    ]);
    // fora da janela de 30 dias
    expect(listRecentCharges(new Date("2027-02-01T00:00:00Z").getTime())).toEqual([]);
  });
});

describe("cobrança no Slack", () => {
  const SLACK = "https://hooks.slack.com/services/T000/B000/xxxx";
  const TEAMS = "https://contoso.webhook.office.com/webhookb2/abc";
  const withFetch = async (reply: () => Response, run: () => Promise<unknown>) => {
    const sent: { url: string; body: any }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: any, init: any) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      return reply();
    }) as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = real;
    }
    return sent;
  };

  it("o canal único antigo continua valendo", async () => {
    const { writeSetting } = await import("../db.server");
    const { readChargeChannels } = await import("../charge-channels.server");
    writeSetting("charge_webhook", { url: TEAMS });
    expect(readChargeChannels()).toEqual({ slack: "", teams: TEAMS, mentions: {} });
    writeSetting("charge_webhook", { url: SLACK });
    expect(readChargeChannels()).toMatchObject({ slack: SLACK, teams: "" });
  });

  it("menciona o técnico e não deixa o título do chamado notificar o canal", async () => {
    const { saveChargeChannels, postToChargeChannel } = await import("../charge-channels.server");
    saveChargeChannels({ slack: SLACK, teams: TEAMS, mentions: { Ana: "U012AB3CD" } });
    const text = "Chamado #1 – <!channel> R&D";
    const ok = () => new Response("ok");
    const slack = await withFetch(ok, () =>
      postToChargeChannel("slack", "Cobrança", text, ["Ana", "Ana", "Bruno", null]),
    );
    expect(slack).toEqual([
      { url: SLACK, body: { text: "<@U012AB3CD>\nChamado #1 – &lt;!channel&gt; R&amp;D" } },
    ]);
    const teams = await withFetch(ok, () =>
      postToChargeChannel("teams", "Cobrança", text, ["Ana"]),
    );
    expect(teams[0].url).toBe(TEAMS);
    expect(teams[0].body.text).not.toContain("U012AB3CD");
  });

  it("explica a recusa do Slack e a falta de canal", async () => {
    const { saveChargeChannels, postToChargeChannel } = await import("../charge-channels.server");
    const gone = () => new Response("channel_is_archived", { status: 410 });
    await expect(withFetch(gone, () => postToChargeChannel("slack", "t", "x"))).rejects.toThrow(
      /canal foi arquivado/,
    );
    saveChargeChannels({ slack: "", teams: "", mentions: {} });
    await expect(postToChargeChannel("slack", "t", "x")).rejects.toThrow(/não está configurado/);
  });

  it("aceita só o link de canal do Slack", async () => {
    const { isSlackChannelUrl } = await import("../../glpi/slack");
    expect(isSlackChannelUrl(SLACK)).toBe(true);
    expect(isSlackChannelUrl("https://hooks.slack.com/triggers/T0/1/abc")).toBe(false);
    expect(isSlackChannelUrl("https://hooks.slack.com.evil.com/services/T/B/x")).toBe(false);
    expect(isSlackChannelUrl("http://hooks.slack.com/services/T/B/x")).toBe(false);
  });
});

describe("envio de e-mail pela tela", () => {
  const form = {
    provider: "google" as const,
    host: "",
    port: 25,
    email: "painel@pontestur.com.br",
    user: "",
    pass: "abcd efgh ijkl mnop",
  };

  it("preenche o servidor do provedor e limpa os espaços da senha de app", async () => {
    const { completeMailSettings } = await import("../mail.server");
    expect(completeMailSettings(form, null)).toMatchObject({
      host: "smtp.gmail.com",
      port: 587,
      pass: "abcdefghijklmnop",
    });
  });

  it("só reaproveita a senha salva no mesmo servidor e usuário", async () => {
    const { completeMailSettings } = await import("../mail.server");
    const saved = completeMailSettings(form, null);
    const blank = { ...form, pass: "" };
    expect(completeMailSettings(blank, saved).pass).toBe("abcdefghijklmnop");
    expect(completeMailSettings({ ...blank, email: "x@pontestur.com.br" }, saved).pass).toBe("");
    const other = { ...blank, provider: "outro" as const, host: "smtp.malicioso.com" };
    expect(completeMailSettings(other, saved).pass).toBe("");
  });

  it("a conta da tela vale no lugar do servidor e exige confirmação de conta", async () => {
    const m = await import("../mail.server");
    expect(m.mailSource()).toBe("nenhum");
    expect(m.requiresEmailVerification()).toBe(false);
    m.saveMailSettings(m.completeMailSettings(form, null));
    expect(m.mailSource()).toBe("painel");
    expect(m.requiresEmailVerification()).toBe(true);
    m.removeMailSettings();
    expect(m.isMailConfigured()).toBe(false);
    await expect(m.sendMail({ to: "a@b.com", subject: "x", text: "x" })).rejects.toThrow(
      /não configurado/,
    );
  });

  it("explica as falhas mais comuns", async () => {
    const { explainMailError: ex } = await import("../mail.server");
    const auth = (response: string) => ({ code: "EAUTH", response });
    expect(
      ex(auth("535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled")),
    ).toMatch(/TI/);
    expect(ex(auth("534-5.7.9 Application-specific password required"), "google")).toMatch(
      /senha de app/,
    );
    expect(ex(auth("535-5.7.8 Username and Password not accepted"), "google")).toMatch(/16 letras/);
    expect(ex({ code: "EDNS", message: "getaddrinfo ENOTFOUND smtp.x" })).toMatch(/não encontrado/);
    expect(ex({ code: "ETIMEDOUT", message: "Connection timeout" })).toMatch(/não respondeu/);
  });
});

describe("tarefas agendadas", () => {
  const TEAMS = "https://contoso.webhook.office.com/webhookb2/abc";
  const real = globalThis.fetch;
  let httpStatus = 200;
  let sent = 0;
  /** Fila acima do limite e sem intervalo: o alerta sempre tem o que avisar. */
  const rule = (id: string, webhookUrl = TEAMS) => ({
    ...newAlertRule(),
    id,
    name: id,
    kind: "open_queue" as const,
    threshold: 0,
    cooldownMin: 0,
    webhookUrl,
  });
  const at = (min: number) => new Date(Date.now() + min * 60_000);
  const events = (id: string) =>
    (
      getDb().prepare("SELECT COUNT(*) AS n FROM alert_events WHERE rule_id = ?").get(id) as {
        n: number;
      }
    ).n;

  beforeAll(() => {
    globalThis.fetch = (async () => {
      sent++;
      await new Promise((r) => setTimeout(r, 10));
      return new Response("", { status: httpStatus });
    }) as typeof fetch;
    const openedAt = new Date().toISOString();
    writeDoc(
      "dataset",
      { source: "csv", tickets: [{ id: 1, title: "A", openedAt, status: "Em aberto" }] },
      null,
    );
  });
  beforeEach(() => {
    httpStatus = 200;
    sent = 0;
  });
  afterAll(() => {
    globalThis.fetch = real;
  });

  it("alerta com falha espera 5, 15 e 60 minutos; o teste manual ignora a espera", async () => {
    writeDoc("alert_rules", { items: [rule("falha")] }, null);
    const run = async (min: number) => (await processAlerts(at(min))).map((r) => r.status);
    httpStatus = 500;
    expect(await run(0)).toEqual(["error"]);
    expect(await run(4)).toEqual([]);
    expect(await run(6)).toEqual(["error"]);
    expect(await run(14)).toEqual([]);
    expect(await run(16)).toEqual(["error"]);
    expect(await run(59)).toEqual([]);
    expect(await run(61)).toEqual(["error"]);
    expect(await run(59)).toEqual([]);
    expect(events("falha")).toBe(4);
    // envio com sucesso zera a contagem
    httpStatus = 200;
    expect(await processAlerts(at(1), "falha", true)).toMatchObject([{ status: "success" }]);
    expect(await run(1)).toEqual(["success"]);
    httpStatus = 500;
    expect(await run(1)).toEqual(["error"]);
    expect(await run(6)).toEqual(["error"]);
  });

  it("alerta sem destino também espera, sem segurar os outros", async () => {
    writeDoc("alert_rules", { items: [rule("vazio", ""), rule("ok")] }, null);
    expect((await processAlerts(at(0))).map((r) => r.status)).toEqual(["skipped", "success"]);
    expect((await processAlerts(at(1))).map((r) => r.rule)).toEqual(["ok"]);
  });

  it("chamadas simultâneas usam a mesma execução", async () => {
    writeDoc("alert_rules", { items: [rule("junto")] }, null);
    const [a, b] = await Promise.all([runJobs(), runJobs()]);
    expect(a).toMatchObject({ reports: 0, alerts: 1 });
    expect(b).toBe(a);
    expect(sent).toBe(1);
    expect(await runJobs(at(1))).not.toBe(a);
    expect(sent).toBe(2);
  });

  it("falha nos relatórios não impede os alertas, nem o contrário", async () => {
    writeDoc("alert_rules", { items: [rule("isolado")] }, null);
    writeDoc("report_schedules", { items: [null] }, null);
    expect(await runJobs()).toMatchObject({ reports: expect.stringMatching(/^erro/), alerts: 1 });
    writeDoc("report_schedules", { items: [] }, null);
    writeDoc("alert_rules", { items: [null] }, null);
    expect(await runJobs()).toMatchObject({ reports: 0, alerts: expect.stringMatching(/^erro/) });
  });
});
