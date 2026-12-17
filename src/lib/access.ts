import { z } from "zod";
import { kvGet, kvSet, kvUpdate } from "./backend/kv";
import { appendAudit } from "./workspace";

// ---------------------------------------------------------------------------
// Validação (mesmas regras quando o banco/autenticação forem integrados)
// ---------------------------------------------------------------------------

export const nameSchema = z
  .string()
  .trim()
  .min(1, "Informe o nome.")
  .max(120, "O nome deve ter até 120 caracteres.");

export const emailSchema = z
  .string()
  .trim()
  .max(254, "O e-mail deve ter até 254 caracteres.")
  .email("Informe um e-mail válido.");

export const passwordSchema = z
  .string()
  .min(8, "A senha deve ter ao menos 8 caracteres.")
  .max(128, "A senha deve ter até 128 caracteres.");

export const signUpSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe a senha."),
});
export const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    message: "As senhas não conferem.",
    path: ["confirm"],
  });

export function firstError(result: { success: boolean; error?: z.ZodError }): string | null {
  if (result.success || !result.error) return null;
  return result.error.issues[0]?.message ?? "Dados inválidos.";
}

// ---------------------------------------------------------------------------
// Contas e sessão
//
// FASE ATUAL (sem banco): contas locais no navegador, apenas para uso e
// demonstração do fluxo. NÃO é autenticação segura de produção. A primeira
// conta criada torna-se administradora; as demais aguardam liberação.
// ---------------------------------------------------------------------------

export type Role = "admin" | "viewer";

interface StoredAccount {
  id: string;
  name: string;
  email: string;
  salt: string;
  passwordHash: string;
  role: Role | null;
  createdAt: string;
}

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  label: string;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  createdAt: string;
}

const ACCOUNTS = "accounts";
const SESSION = "pontestur.session";
const RECOVERY = "pontestur.recovery";

const listeners = new Set<() => void>();
export function onAuthChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((l) => l());

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomId(bytes = 16) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function hashPassword(password: string, salt: string) {
  let h = `${salt}:${password}`;
  for (let i = 0; i < 1000; i++) h = await sha256(h);
  return h;
}

async function accounts(): Promise<StoredAccount[]> {
  return (await kvGet<StoredAccount[]>(ACCOUNTS)) ?? [];
}

const toUser = (a: StoredAccount): CurrentUser => ({
  id: a.id,
  name: a.name,
  email: a.email,
  role: a.role,
  label: a.name || a.email,
});

function sessionUserId(): string | null {
  if (typeof localStorage === "undefined") return null;
  return localStorage.getItem(SESSION);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const id = sessionUserId();
  if (!id) return null;
  const acc = (await accounts()).find((a) => a.id === id);
  return acc ? toUser(acc) : null;
}

export async function signUp(input: {
  name: string;
  email: string;
  password: string;
}): Promise<CurrentUser> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstError(parsed)!);
  const { name, email, password } = parsed.data;
  const salt = randomId();
  const passwordHash = await hashPassword(password, salt);
  const acc = await kvUpdate<StoredAccount[]>(ACCOUNTS, (cur) => {
    const list = cur ?? [];
    if (list.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
      throw new Error("Já existe uma conta com este e-mail.");
    }
    const hasAdmin = list.some((a) => a.role === "admin");
    list.push({
      id: randomId(),
      name,
      email,
      salt,
      passwordHash,
      role: hasAdmin ? null : "admin",
      createdAt: new Date().toISOString(),
    });
    return list;
  }).then((list) => list.find((a) => a.email === email)!);
  localStorage.setItem(SESSION, acc.id);
  await appendAudit(acc.id, acc.name, "signup", acc.email);
  emit();
  return toUser(acc);
}

export async function signIn(input: { email: string; password: string }): Promise<CurrentUser> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstError(parsed)!);
  const acc = (await accounts()).find(
    (a) => a.email.toLowerCase() === parsed.data.email.toLowerCase(),
  );
  const ok = acc && (await hashPassword(parsed.data.password, acc.salt)) === acc.passwordHash;
  if (!acc || !ok) throw new Error("E-mail ou senha inválidos.");
  localStorage.setItem(SESSION, acc.id);
  await appendAudit(acc.id, acc.name, "login");
  emit();
  return toUser(acc);
}

export async function signOut() {
  const user = await getCurrentUser();
  if (user) await appendAudit(user.id, user.label, "logout");
  localStorage.removeItem(SESSION);
  emit();
}

/**
 * Recuperação de senha. Com o banco/serviço de e-mail integrado, um link é
 * enviado ao e-mail. Na fase local, uma sessão de recuperação é criada no
 * próprio navegador e o usuário é levado à tela de nova senha.
 */
export async function requestPasswordRecovery(email: string): Promise<boolean> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) throw new Error(firstError(parsed)!);
  const acc = (await accounts()).find((a) => a.email.toLowerCase() === parsed.data.toLowerCase());
  if (!acc) return false;
  sessionStorage.setItem(RECOVERY, JSON.stringify({ id: acc.id, exp: Date.now() + 15 * 60_000 }));
  return true;
}

export function hasRecoverySession(): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    const r = JSON.parse(sessionStorage.getItem(RECOVERY) ?? "null");
    return !!r && r.exp > Date.now();
  } catch {
    return false;
  }
}

export async function completePasswordReset(password: string, confirm: string) {
  const parsed = resetSchema.safeParse({ password, confirm });
  if (!parsed.success) throw new Error(firstError(parsed)!);
  const rec = JSON.parse(sessionStorage.getItem(RECOVERY) ?? "null");
  if (!rec || rec.exp < Date.now()) throw new Error("Sessão de recuperação inválida ou expirada.");
  const salt = randomId();
  const passwordHash = await hashPassword(password, salt);
  await kvUpdate<StoredAccount[]>(ACCOUNTS, (cur) =>
    (cur ?? []).map((a) => (a.id === rec.id ? { ...a, salt, passwordHash } : a)),
  );
  sessionStorage.removeItem(RECOVERY);
  await appendAudit(rec.id, null, "password_reset");
}

// ---------------------------------------------------------------------------
// Gestão de usuários (administrador)
// ---------------------------------------------------------------------------

async function requireAdmin(): Promise<CurrentUser> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") throw new Error("Ação permitida apenas para administradores.");
  return me;
}

export async function listUsers(): Promise<UserSummary[]> {
  await requireAdmin();
  return (await accounts())
    .map(({ id, name, email, role, createdAt }) => ({ id, name, email, role, createdAt }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function updateDisplayName(userId: string, name: string) {
  const me = await requireAdmin();
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) throw new Error(firstError(parsed)!);
  await kvUpdate<StoredAccount[]>(ACCOUNTS, (cur) =>
    (cur ?? []).map((a) => (a.id === userId ? { ...a, name: parsed.data } : a)),
  );
  await appendAudit(me.id, me.label, "profile_updated", userId);
  emit();
}

export class LastAdminError extends Error {
  constructor() {
    super("Não é possível remover o último administrador.");
  }
}

/** Define o acesso: 'admin' | 'viewer' | 'none'. Protege o último administrador. */
export async function manageAccess(userId: string, role: Role | "none") {
  const me = await requireAdmin();
  await kvUpdate<StoredAccount[]>(ACCOUNTS, (cur) => {
    const list = cur ?? [];
    const target = list.find((a) => a.id === userId);
    if (!target) throw new Error("Usuário não encontrado.");
    const admins = list.filter((a) => a.role === "admin").length;
    if (target.role === "admin" && role !== "admin" && admins <= 1) throw new LastAdminError();
    target.role = role === "none" ? null : role;
    return list;
  });
  await appendAudit(me.id, me.label, "access_changed", userId, { role });
  emit();
}

export async function deleteUser(userId: string) {
  const me = await requireAdmin();
  if (userId === me.id) throw new Error("Você não pode excluir a própria conta.");
  await kvUpdate<StoredAccount[]>(ACCOUNTS, (cur) => {
    const list = cur ?? [];
    const target = list.find((a) => a.id === userId);
    if (!target) throw new Error("Usuário não encontrado.");
    if (target.role === "admin" && list.filter((a) => a.role === "admin").length <= 1)
      throw new LastAdminError();
    return list.filter((a) => a.id !== userId);
  });
  await appendAudit(me.id, me.label, "user_deleted", userId);
  emit();
}

/** Usado apenas em testes. */
export async function __resetAccountsForTests() {
  await kvSet(ACCOUNTS, []);
  localStorage.removeItem(SESSION);
}
