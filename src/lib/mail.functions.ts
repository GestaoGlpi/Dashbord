import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "./server/auth.server";
import { serverConfig } from "./server/config.server";
import { audit, getDb } from "./server/db.server";
import {
  completeMailSettings,
  mailSource,
  readMailSettings,
  removeMailSettings,
  saveMailSettings,
  sendMail,
} from "./server/mail.server";

/** Situação do envio de e-mail — a senha nunca é retornada. */
export const getMailSettingsFn = createServerFn({ method: "GET" }).handler(async () => {
  const me = requireUser("admin");
  const s = readMailSettings();
  return {
    source: mailSource(),
    settings: s && { ...s, pass: "", hasPassword: !!s.pass },
    testTo: me.email,
    /** Os links dos e-mails só abrem no computador onde o painel roda. */
    localLinks: /^https?:\/\/(localhost|127\.)/i.test(serverConfig.appUrl),
  };
});

/** Envia o teste com os dados informados e só salva se o servidor de e-mail aceitar. */
export const saveMailSettingsFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      provider: z.enum(["google", "microsoft", "outro"]),
      host: z.string().trim().max(255),
      port: z.number().int().min(1).max(65535),
      email: z.string().trim().toLowerCase().email("Informe o e-mail da conta."),
      user: z.string().trim().max(200),
      pass: z.string().max(200),
      testTo: z.string().trim().email("Informe para quem vai o teste."),
    }),
  )
  .handler(async ({ data: { testTo, ...form } }) => {
    const me = requireUser("admin");
    const s = completeMailSettings(form);
    if (!s.host) throw new Error("Informe o servidor de e-mail.");
    if (!s.pass && s.provider !== "outro") throw new Error("Informe a senha.");
    await sendMail(
      {
        to: testTo,
        subject: "Teste do Painel GLPI PontesTur",
        text: `O envio de e-mail do painel está funcionando.\n\nConfirmações de conta, recuperação de senha, relatórios e alertas vão sair de ${s.email}.`,
      },
      s,
    );
    saveMailSettings(s);
    // com e-mail ativo a confirmação de conta é exigida: quem configurou não pode ficar de fora
    getDb().prepare("UPDATE users SET email_verified = 1 WHERE id = ?").run(me.id);
    audit(me.id, me.label, "mail_updated", s.email, { provider: s.provider });
    return { ok: true as const };
  });

/** Apaga a conta salva e volta ao que está definido no servidor. */
export const removeMailSettingsFn = createServerFn({ method: "POST" }).handler(async () => {
  const me = requireUser("admin");
  removeMailSettings();
  audit(me.id, me.label, "mail_updated", "removido");
  return { ok: true as const };
});
