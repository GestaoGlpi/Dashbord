import path from "node:path";

/** Configuração do servidor (variáveis de ambiente). */
function list(v: string | undefined, fallback: string) {
  return (v ?? fallback)
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

export const serverConfig = {
  dataDir: path.resolve(process.env.DATA_DIR ?? ".data"),
  /** Endereço público do painel, usado nos links enviados por e-mail. */
  appUrl: (process.env.APP_URL ?? "http://localhost:3080").replace(/\/+$/, ""),
  /** Somente e-mails destes domínios podem criar conta e entrar. */
  allowedDomains: list(process.env.ALLOWED_EMAIL_DOMAINS, "pontestur.com.br"),
  /** Papel dado automaticamente a novas contas do domínio permitido. */
  newUserRole: (process.env.NEW_USERS_ROLE === "none" ? null : "viewer") as "viewer" | null,
  /** Há um proxy reverso confiável na frente, que informa o IP real de quem acessa. */
  trustProxy: process.env.TRUST_PROXY === "true",
  cronSecret: process.env.CRON_SECRET ?? "",
  smtp: {
    host: process.env.SMTP_HOST ?? "",
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    user: process.env.SMTP_USER ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from: process.env.SMTP_FROM ?? "Painel GLPI PontesTur <painel@pontestur.com.br>",
  },
};

export const isMailConfigured = () => !!serverConfig.smtp.host;

/** Confirmação de e-mail obrigatória sempre que houver SMTP (pode ser desligada explicitamente). */
export const requiresEmailVerification = () =>
  isMailConfigured() && process.env.REQUIRE_EMAIL_VERIFICATION !== "false";

export function isAllowedEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return serverConfig.allowedDomains.includes(domain);
}
