import { escapeSlack } from "../glpi/slack";

/** Hosts reconhecidos para webhooks de Slack e Microsoft Teams. */
export function webhookKind(url: string): "slack" | "teams" | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "hooks.slack.com") return "slack";
  if (
    h.endsWith(".webhook.office.com") ||
    h.endsWith(".logic.azure.com") ||
    h.endsWith(".powerplatform.com") ||
    h.endsWith(".powerautomate.com")
  )
    return "teams";
  return null;
}

/** Respostas do Slack que quem configurou consegue resolver. */
const SLACK_ERRORS: Record<string, string> = {
  no_service: "o link do canal foi desativado ou não existe mais. Gere outro no Slack",
  no_team: "o link do canal não é válido. Copie de novo no Slack",
  invalid_token: "o link do canal não é válido. Copie de novo no Slack",
  channel_not_found: "o canal não existe mais. Gere um link para outro canal",
  channel_is_archived: "o canal foi arquivado. Gere um link para outro canal",
  action_prohibited: "um administrador do Slack bloqueou o envio para este canal",
  posting_to_general_channel_denied: "só administradores do Slack podem publicar neste canal",
};

/** @param mentions menções do Slack já montadas (<@ID>), colocadas antes do texto. */
export async function postWebhook(url: string, title: string, text: string, mentions = "") {
  const kind = webhookKind(url);
  if (!kind)
    throw new Error("Webhook não reconhecido: use uma URL HTTPS do Slack ou do Microsoft Teams.");
  const body =
    kind === "slack"
      ? { text: [mentions, escapeSlack(text)].filter(Boolean).join("\n") }
      : {
          "@type": "MessageCard",
          "@context": "https://schema.org/extensions",
          summary: title,
          themeColor: "2D6A2E",
          title,
          text: text.replace(/\n/g, "<br>"),
        };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const code = kind === "slack" ? (await res.text().catch(() => "")).trim() : "";
    throw new Error(
      Object.hasOwn(SLACK_ERRORS, code)
        ? `O Slack recusou: ${SLACK_ERRORS[code]}.`
        : `O destino respondeu ${res.status}.`,
    );
  }
  return kind;
}
