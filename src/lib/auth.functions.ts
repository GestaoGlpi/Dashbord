import { createServerFn } from "@tanstack/react-start";
import { getRequestIP } from "@tanstack/react-start/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { emailSchema, nameSchema, resetSchema, signInSchema, signUpSchema } from "./auth-schema";
import {
  AuthError,
  clearFailures,
  consumeOneTimeToken,
  countAdmins,
  createOneTimeToken,
  endAllSessions,
  endSession,
  findUserByEmail,
  findUserById,
  getDummyHash,
  getSessionUser,
  hashPassword,
  requireUser,
  startSession,
  takeAttempt,
  verifyPassword,
  type Role,
} from "./server/auth.server";
import {
  isAllowedEmail,
  isMailConfigured,
  requiresEmailVerification,
  serverConfig,
} from "./server/config.server";
import { audit, getDb, nowIso } from "./server/db.server";
import { sendMail } from "./server/mail.server";

const ip = () => {
  try {
    // o cabeçalho X-Forwarded-For pode ser inventado por quem chama: só vale com proxy confiável
    return getRequestIP({ xForwardedFor: serverConfig.trustProxy }) ?? "local";
  } catch {
    return "local";
  }
};

function domainMessage() {
  const d = serverConfig.allowedDomains.map((x) => `@${x}`).join(", ");
  return `Acesso restrito a e-mails ${d}.`;
}

async function sendVerification(userId: string, email: string, name: string) {
  const token = createOneTimeToken(userId, "verify", 48);
  const link = `${serverConfig.appUrl}/verify-email?token=${token}`;
  await sendMail({
    to: email,
    subject: "Confirme seu e-mail — Painel GLPI PontesTur",
    text: `Olá, ${name}.\n\nPara ativar sua conta no Painel GLPI PontesTur, abra o link abaixo (válido por 48 horas):\n\n${link}\n\nSe você não pediu este acesso, ignore esta mensagem.`,
  });
}

/** Configuração pública da tela de entrada. */
export const getAuthConfig = createServerFn({ method: "GET" }).handler(async () => ({
  allowedDomains: serverConfig.allowedDomains,
  emailVerification: requiresEmailVerification(),
  mailConfigured: isMailConfigured(),
}));

export const getMe = createServerFn({ method: "GET" }).handler(async () => getSessionUser());

export const signUpFn = createServerFn({ method: "POST" })
  .validator(signUpSchema)
  .handler(async ({ data }) => {
    takeAttempt(`signup:${ip()}`, 30);
    if (!isAllowedEmail(data.email)) throw new AuthError(domainMessage());
    const passwordHash = await hashPassword(data.password);
    // daqui até a gravação não há espera: dois cadastros ao mesmo tempo não se misturam
    if (findUserByEmail(data.email)) {
      throw new AuthError(
        "Já existe uma conta com este e-mail. Use “Esqueci minha senha” se necessário.",
      );
    }
    const db = getDb();
    const id = randomUUID();
    const firstAdmin = countAdmins() === 0;
    const role: Role | null = firstAdmin ? "admin" : serverConfig.newUserRole;
    const verify = requiresEmailVerification();
    db.prepare(
      "INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, data.email.toLowerCase(), data.name, passwordHash, role, verify ? 0 : 1, nowIso());
    audit(id, data.name, "signup", data.email.toLowerCase(), { role });
    if (verify) {
      await sendVerification(id, data.email, data.name);
      return { status: "verify" as const, email: data.email.toLowerCase() };
    }
    startSession(id);
    return { status: "ok" as const, role };
  });

export const signInFn = createServerFn({ method: "POST" })
  .validator(signInSchema)
  .handler(async ({ data }) => {
    const account = `login:${data.email.toLowerCase()}`;
    const key = `${account}:${ip()}`;
    takeAttempt(key);
    // limite também por conta, para tentativas vindas de vários endereços
    takeAttempt(account, 30);
    const user = findUserByEmail(data.email);
    const ok = await verifyPassword(data.password, user?.password_hash ?? (await getDummyHash()));
    if (!user || !ok) throw new AuthError("E-mail ou senha inválidos.");
    clearFailures(key);
    clearFailures(account);
    if (!isAllowedEmail(user.email)) throw new AuthError(domainMessage());
    if (requiresEmailVerification() && !user.email_verified) {
      return { status: "verify" as const, email: user.email };
    }
    startSession(user.id);
    audit(user.id, user.name, "login");
    return { status: "ok" as const };
  });

export const resendVerificationFn = createServerFn({ method: "POST" })
  .validator(z.object({ email: emailSchema }))
  .handler(async ({ data }) => {
    takeAttempt(`resend:${ip()}`, 5);
    const user = findUserByEmail(data.email);
    if (user && !user.email_verified && isAllowedEmail(user.email) && requiresEmailVerification()) {
      await sendVerification(user.id, user.email, user.name);
    }
    return { ok: true as const };
  });

export const verifyEmailFn = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(10).max(200) }))
  .handler(async ({ data }) => {
    const userId = consumeOneTimeToken(data.token, "verify");
    if (!userId) throw new AuthError("Link de confirmação inválido ou expirado.");
    getDb().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(userId);
    const u = findUserById(userId);
    audit(userId, u?.name ?? null, "email_verified");
    startSession(userId);
    return { ok: true as const };
  });

export const signOutFn = createServerFn({ method: "POST" }).handler(async () => {
  const u = getSessionUser();
  if (u) audit(u.id, u.label, "logout");
  endSession();
  return { ok: true as const };
});

/** Recuperação de senha: envia link por e-mail (resposta igual exista ou não a conta). */
export const requestPasswordResetFn = createServerFn({ method: "POST" })
  .validator(z.object({ email: emailSchema }))
  .handler(async ({ data }) => {
    takeAttempt(`reset:${ip()}`, 5);
    if (!isMailConfigured()) return { mail: false as const };
    const user = findUserByEmail(data.email);
    if (user && isAllowedEmail(user.email)) {
      const token = createOneTimeToken(user.id, "reset", 2);
      const link = `${serverConfig.appUrl}/reset-password?token=${token}`;
      await sendMail({
        to: user.email,
        subject: "Redefinição de senha — Painel GLPI PontesTur",
        text: `Olá, ${user.name}.\n\nPara definir uma nova senha, abra o link abaixo (válido por 2 horas):\n\n${link}\n\nSe você não pediu a redefinição, ignore esta mensagem.`,
      });
    }
    return { mail: true as const };
  });

export const completePasswordResetFn = createServerFn({ method: "POST" })
  .validator(
    z.object({ token: z.string().min(10).max(200), password: z.string(), confirm: z.string() }),
  )
  .handler(async ({ data }) => {
    const parsed = resetSchema.safeParse(data);
    if (!parsed.success) throw new AuthError(parsed.error.issues[0]?.message ?? "Dados inválidos.");
    const userId = consumeOneTimeToken(data.token, "reset");
    if (!userId) throw new AuthError("Link de redefinição inválido ou expirado.");
    getDb()
      .prepare("UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?")
      .run(await hashPassword(data.password), userId);
    endAllSessions(userId);
    audit(userId, findUserById(userId)?.name ?? null, "password_reset");
    return { ok: true as const };
  });

// ---------------------------------------------------------------------------
// Gestão de usuários (administrador)
// ---------------------------------------------------------------------------

export const listUsersFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  const rows = getDb()
    .prepare(
      "SELECT id, email, name, role, email_verified, created_at FROM users ORDER BY created_at",
    )
    .all() as {
    id: string;
    email: string;
    name: string;
    role: Role | null;
    email_verified: number;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    emailVerified: !!r.email_verified,
    allowedDomain: isAllowedEmail(r.email),
    createdAt: r.created_at,
  }));
});

export const updateDisplayNameFn = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string(), name: nameSchema }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    getDb().prepare("UPDATE users SET name = ? WHERE id = ?").run(data.name, data.userId);
    audit(me.id, me.label, "profile_updated", data.userId);
    return { ok: true as const };
  });

export const manageAccessFn = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string(), role: z.enum(["admin", "viewer", "none"]) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const target = findUserById(data.userId);
    if (!target) throw new Error("Usuário não encontrado.");
    if (target.role === "admin" && data.role !== "admin" && countAdmins() <= 1) {
      throw new Error("Não é possível remover o último administrador.");
    }
    getDb()
      .prepare("UPDATE users SET role = ? WHERE id = ?")
      .run(data.role === "none" ? null : data.role, data.userId);
    audit(me.id, me.label, "access_changed", target.email, { role: data.role });
    return { ok: true as const };
  });

export const deleteUserFn = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    if (data.userId === me.id) throw new Error("Você não pode excluir a própria conta.");
    const target = findUserById(data.userId);
    if (!target) throw new Error("Usuário não encontrado.");
    if (target.role === "admin" && countAdmins() <= 1)
      throw new Error("Não é possível excluir o último administrador.");
    getDb().prepare("DELETE FROM users WHERE id = ?").run(data.userId);
    audit(me.id, me.label, "user_deleted", target.email);
    return { ok: true as const };
  });

/** Gera link de redefinição para o administrador repassar (útil sem SMTP). */
export const adminResetLinkFn = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const target = findUserById(data.userId);
    if (!target) throw new Error("Usuário não encontrado.");
    const token = createOneTimeToken(target.id, "reset", 24);
    audit(me.id, me.label, "reset_link_created", target.email);
    return { link: `${serverConfig.appUrl}/reset-password?token=${token}` };
  });

/** Confirma manualmente o e-mail de um usuário (administrador). */
export const adminVerifyEmailFn = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    getDb().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(data.userId);
    audit(me.id, me.label, "email_verified_by_admin", data.userId);
    return { ok: true as const };
  });
