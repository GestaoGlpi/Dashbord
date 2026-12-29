import nodemailer from "nodemailer";
import { MAIL_PROVIDERS, type MailProvider, type MailSettings } from "../mail-providers";
import { serverConfig } from "./config.server";
import { deleteSetting, readSetting, writeSetting } from "./db.server";

const MAIL_SETTING = "mail";

/** Conta salva na tela; null = usar as variáveis SMTP_* do servidor. */
export const readMailSettings = () => readSetting<MailSettings>(MAIL_SETTING);
export const saveMailSettings = (s: MailSettings) => writeSetting(MAIL_SETTING, s);
export const removeMailSettings = () => deleteSetting(MAIL_SETTING);

/** De onde sai o e-mail: conta da tela, variáveis do servidor, caixa de teste do Docker ou nada. */
export function mailSource(): "painel" | "servidor" | "teste" | "nenhum" {
  if (readMailSettings()) return "painel";
  if (!serverConfig.smtp.host) return "nenhum";
  return serverConfig.smtp.host === "mailpit" ? "teste" : "servidor";
}

export const isMailConfigured = () => mailSource() !== "nenhum";

/** Confirmação de e-mail obrigatória sempre que houver SMTP (pode ser desligada explicitamente). */
export const requiresEmailVerification = () =>
  isMailConfigured() && process.env.REQUIRE_EMAIL_VERIFICATION !== "false";

/** Completa o formulário: servidor do provedor e senha já salva, se a conta for a mesma. */
export function completeMailSettings(
  form: MailSettings,
  saved: MailSettings | null = readMailSettings(),
): MailSettings {
  const fixed = form.provider === "outro" ? null : MAIL_PROVIDERS[form.provider];
  const s: MailSettings = {
    ...form,
    host: (fixed?.host ?? form.host).toLowerCase(),
    port: fixed?.port ?? form.port,
    user: fixed ? "" : form.user,
    // o Google mostra a senha de app em blocos separados por espaço
    pass: form.provider === "google" ? form.pass.replace(/\s+/g, "") : form.pass,
  };
  // a senha salva só vale para o mesmo servidor e usuário: nunca é enviada a outro destino
  const login = (x: MailSettings) => x.user || x.email;
  if (!s.pass && saved && saved.host === s.host && login(saved) === login(s)) s.pass = saved.pass;
  return s;
}

function transport(settings: MailSettings | null) {
  const timeouts = {
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  };
  if (settings) {
    const secure = settings.port === 465;
    return nodemailer.createTransport({
      ...timeouts,
      host: settings.host,
      port: settings.port,
      secure,
      // a senha nunca viaja sem criptografia
      requireTLS: !secure && !!settings.pass,
      auth: settings.pass
        ? { user: settings.user || settings.email, pass: settings.pass }
        : undefined,
    });
  }
  const s = serverConfig.smtp;
  return nodemailer.createTransport({
    ...timeouts,
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
  });
}

/** Traduz a falha do envio para algo que a pessoa consiga resolver. */
export function explainMailError(e: any, provider: MailProvider = "outro"): string {
  const reply = String(e?.response ?? e?.message ?? e);
  const code = String(e?.code ?? "");
  if (/SmtpClientAuthentication is disabled|5\.7\.139/i.test(reply))
    return "A Microsoft bloqueou o envio por esta conta. Peça à TI para liberar o “SMTP autenticado” dela no Microsoft 365.";
  if (/application-specific password/i.test(reply))
    return "O Google exige uma senha de app. Crie uma em myaccount.google.com/apppasswords e use no lugar da senha normal.";
  if (code === "EAUTH")
    return provider === "google"
      ? "O Google recusou o login. Confira o e-mail e use a senha de app de 16 letras, não a senha normal da conta."
      : "O servidor recusou o login. Confira o e-mail e a senha.";
  if (/SendAsDenied|5\.7\.60|not allowed to send as/i.test(reply))
    return "O servidor não deixa esta conta enviar com esse e-mail de remetente.";
  if (code === "EENVELOPE") return `O servidor recusou o remetente ou o destinatário: ${reply}`;
  if (code === "EDNS" || /ENOTFOUND|EAI_AGAIN/.test(reply))
    return "Servidor não encontrado. Confira o endereço digitado e a internet.";
  if (code === "ETLS" || /certificate|wrong version number|STARTTLS|SSL routines/i.test(reply))
    return "Não foi possível abrir uma conexão segura. Confira a porta: 465 ou 587.";
  if (["ETIMEDOUT", "ECONNECTION", "ESOCKET", "ECONNREFUSED"].includes(code))
    return "O servidor de e-mail não respondeu. Confira a porta; a rede ou o firewall também podem estar bloqueando.";
  return `Falha no envio: ${reply}`;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Corpo HTML simples com a identidade PontesTur. */
export function brandedHtml(title: string, bodyHtml: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f6f3;font-family:Arial,Helvetica,sans-serif;color:#111a13">
  <div style="max-width:600px;margin:24px auto;background:#fff;border:1px solid #e1e7de;border-radius:12px;overflow:hidden">
    <div style="background:#2D6A2E;color:#fff;padding:16px 24px;font-size:18px;font-weight:bold">PontesTur · Painel GLPI</div>
    <div style="padding:24px"><h2 style="margin-top:0;font-size:18px">${escapeHtml(title)}</h2>${bodyHtml}</div>
  </div></body></html>`;
}

export function textToHtml(text: string) {
  return `<p style="line-height:1.6">${escapeHtml(text)
    .replace(/\*(.+?)\*/g, "<b>$1</b>")
    .replace(/\n/g, "<br>")}</p>`;
}

export async function sendMail(
  opts: { to: string | string[]; subject: string; text: string; html?: string },
  settings: MailSettings | null = readMailSettings(),
) {
  if (!settings && !isMailConfigured())
    throw new Error("Envio de e-mail não configurado (Configurações → Avisos).");
  try {
    await transport(settings).sendMail({
      from: settings
        ? { name: "Painel GLPI PontesTur", address: settings.email }
        : serverConfig.smtp.from,
      to: Array.isArray(opts.to) ? opts.to.join(", ") : opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html ?? brandedHtml(opts.subject, textToHtml(opts.text)),
    });
  } catch (e) {
    throw new Error(explainMailError(e, settings?.provider), { cause: e });
  }
}
