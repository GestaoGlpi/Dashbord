import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import {
  deleteCookie,
  getCookie,
  getRequest,
  getRequestHeader,
  setCookie,
} from "@tanstack/react-start/server";
import { isAllowedEmail, serverConfig } from "./config.server";
import { requiresEmailVerification } from "./mail.server";
import { getDb, nowIso } from "./db.server";

const scrypt = promisify(scryptCb) as (
  pw: string,
  salt: Buffer,
  keylen: number,
  opts: object,
) => Promise<Buffer>;

export type Role = "admin" | "viewer";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role | null;
  label: string;
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: Role | null;
  email_verified: number;
  created_at: string;
}

export const SESSION_COOKIE = "pt_session";
const SESSION_DAYS = 30;

// ---------------------------------------------------------------------------
// Senhas e tokens
// ---------------------------------------------------------------------------

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, saltB64, hashB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, {
    ...SCRYPT,
    N: Number(n),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Hash fictício para comparar em tempo constante quando o usuário não existe. */
let dummyHash: Promise<string> | null = null;
export const getDummyHash = () => (dummyHash ??= hashPassword(randomUUID()));

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export function createOneTimeToken(
  userId: string,
  kind: "verify" | "reset",
  hours: number,
): string {
  const token = newToken();
  const db = getDb();
  db.prepare("DELETE FROM tokens WHERE user_id = ? AND kind = ?").run(userId, kind);
  db.prepare("INSERT INTO tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)").run(
    sha256(token),
    userId,
    kind,
    new Date(Date.now() + hours * 3_600_000).toISOString(),
  );
  return token;
}

/** Consome o token (uso único). Retorna o id do usuário ou null se inválido/expirado. */
export function consumeOneTimeToken(token: string, kind: "verify" | "reset"): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT user_id, expires_at FROM tokens WHERE token_hash = ? AND kind = ?")
    .get(sha256(token), kind) as { user_id: string; expires_at: string } | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM tokens WHERE token_hash = ?").run(sha256(token));
  return row.expires_at > nowIso() ? row.user_id : null;
}

// ---------------------------------------------------------------------------
// Sessões
// ---------------------------------------------------------------------------

function isHttps(): boolean {
  try {
    const proto = getRequestHeader("x-forwarded-proto");
    if (proto) return proto.split(",")[0].trim() === "https";
    return new URL(getRequest().url).protocol === "https:";
  } catch {
    return false;
  }
}

export function startSession(userId: string) {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  getDb()
    .prepare(
      "INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      sha256(token),
      userId,
      nowIso(),
      expires.toISOString(),
      (getRequestHeader("user-agent") ?? "").slice(0, 200),
    );
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(),
    path: "/",
    expires,
  });
}

export function endSession() {
  const token = getCookie(SESSION_COOKIE);
  if (token) getDb().prepare("DELETE FROM sessions WHERE id = ?").run(sha256(token));
  deleteCookie(SESSION_COOKIE, { path: "/" });
}

export function endAllSessions(userId: string) {
  getDb().prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

const toSessionUser = (u: UserRow): SessionUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  label: u.name || u.email,
});

/** Usuário da sessão atual (ou null). Valida expiração, domínio e confirmação de e-mail. */
export function getSessionUser(): SessionUser | null {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at AS s_expires FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    )
    .get(sha256(token)) as (UserRow & { s_expires: string }) | undefined;
  if (!row || row.s_expires <= nowIso()) return null;
  if (!isAllowedEmail(row.email)) return null;
  if (requiresEmailVerification() && !row.email_verified) return null;
  return toSessionUser(row);
}

/** Bloqueia chamadas de outra origem (CSRF) em requisições que alteram dados. */
function assertSameOrigin() {
  let req: Request;
  try {
    req = getRequest();
  } catch {
    return;
  }
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return;
  const originHost = new URL(origin).host;
  const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host")];
  // endereço público configurado (ex.: Codespaces ou proxy reverso)
  try {
    hosts.push(new URL(serverConfig.appUrl).host);
  } catch {
    /* APP_URL inválido */
  }
  if (!hosts.some((h) => h && h.split(",")[0].trim() === originHost))
    throw new Error("Origem da requisição não permitida.");
}

export class AuthError extends Error {}

/**
 * Exige sessão válida com acesso liberado. Com role "admin", exige administrador.
 * Deve ser chamada no início de toda função de servidor com dados privados.
 */
export function requireUser(role: "admin" | "viewer" = "viewer"): SessionUser & { role: Role } {
  assertSameOrigin();
  const user = getSessionUser();
  if (!user) throw new AuthError("Sessão expirada. Entre novamente.");
  if (!user.role) throw new AuthError("Seu acesso ainda não foi liberado.");
  if (role === "admin" && user.role !== "admin")
    throw new AuthError("Ação permitida apenas para administradores.");
  return user as SessionUser & { role: Role };
}

export function findUserByEmail(email: string): UserRow | null {
  return (
    (getDb().prepare("SELECT * FROM users WHERE email = ?").get(email.trim()) as
      UserRow | undefined) ?? null
  );
}

export function findUserById(id: string): UserRow | null {
  return (
    (getDb().prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined) ?? null
  );
}

export const countAdmins = () =>
  (getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number })
    .n;

// ---------------------------------------------------------------------------
// Limite de tentativas (memória do processo)
// ---------------------------------------------------------------------------

const attempts = new Map<string, { count: number; until: number }>();
const MAX_KEYS = 5_000;

/** Descarta contagens vencidas (e as mais antigas) para a lista não crescer sem limite. */
function prune(now: number) {
  if (attempts.size < MAX_KEYS) return;
  for (const [k, a] of attempts) if (a.until <= now) attempts.delete(k);
  for (const k of attempts.keys()) {
    if (attempts.size < MAX_KEYS) break;
    attempts.delete(k);
  }
}

export function checkRateLimit(key: string, max = 8) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.until > now && a.count >= max) {
    const min = Math.ceil((a.until - now) / 60_000);
    throw new AuthError(`Muitas tentativas. Tente novamente em ${min} minuto(s).`);
  }
}

export function registerFailure(key: string, windowMs = 15 * 60_000) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.until <= now) {
    prune(now);
    attempts.set(key, { count: 1, until: now + windowMs });
  } else a.count++;
}

/**
 * Conta a tentativa antes de executá-la: pedidos simultâneos não passam do limite.
 * Em caso de sucesso, quem chama zera a contagem com clearFailures.
 */
export function takeAttempt(key: string, max?: number) {
  checkRateLimit(key, max);
  registerFailure(key);
}

export const clearFailures = (key: string) => attempts.delete(key);
