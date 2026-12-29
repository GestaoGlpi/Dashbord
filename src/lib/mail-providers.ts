/** Provedores de e-mail oferecidos em Configurações → Avisos → Envio de e-mail. */
export type MailProvider = "google" | "microsoft" | "outro";

export const MAIL_PROVIDERS: Record<
  MailProvider,
  { label: string; host: string; port: number; name: string }
> = {
  google: { label: "Google (Gmail)", host: "smtp.gmail.com", port: 587, name: "Google" },
  microsoft: {
    label: "Microsoft 365 (Outlook)",
    host: "smtp.office365.com",
    port: 587,
    name: "Microsoft",
  },
  outro: { label: "Outro provedor", host: "", port: 587, name: "servidor de e-mail" },
};

export interface MailSettings {
  provider: MailProvider;
  host: string;
  port: number;
  /** Endereço que aparece como remetente. */
  email: string;
  /** Usuário do login, quando é diferente do e-mail. */
  user: string;
  pass: string;
}
