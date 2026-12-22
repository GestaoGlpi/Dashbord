// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "painel-test-"));
process.env.DATA_DIR = dir;
process.env.ALLOWED_EMAIL_DOMAINS = "pontestur.com.br, @exemplo.com";

const { getDb, readDoc, writeDoc, audit } = await import("../db.server");
const { hashPassword, verifyPassword, createOneTimeToken, consumeOneTimeToken } =
  await import("../auth.server");
const { isAllowedEmail } = await import("../config.server");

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
