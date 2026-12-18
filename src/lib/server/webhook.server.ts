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

export async function postWebhook(url: string, title: string, text: string) {
  const kind = webhookKind(url);
  if (!kind)
    throw new Error("Webhook não reconhecido: use uma URL HTTPS do Slack ou do Microsoft Teams.");
  const body =
    kind === "slack"
      ? { text }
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
  if (!res.ok) throw new Error(`O destino respondeu ${res.status}.`);
  return kind;
}
