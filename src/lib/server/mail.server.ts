import nodemailer, { type Transporter } from "nodemailer";
import { isMailConfigured, serverConfig } from "./config.server";

let transporter: Transporter | null = null;

function getTransport(): Transporter {
  if (transporter) return transporter;
  const s = serverConfig.smtp;
  transporter = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    connectionTimeout: 15_000,
  });
  return transporter;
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

export async function sendMail(opts: {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
}) {
  if (!isMailConfigured()) throw new Error("Envio de e-mail não configurado (SMTP).");
  await getTransport().sendMail({
    from: serverConfig.smtp.from,
    to: Array.isArray(opts.to) ? opts.to.join(", ") : opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html ?? brandedHtml(opts.subject, textToHtml(opts.text)),
  });
}
