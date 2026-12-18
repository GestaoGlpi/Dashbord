/** Reconhecimento de webhooks (usado no navegador para validar o formulário). */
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
