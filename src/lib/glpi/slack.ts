/** Regras das mensagens no Slack, usadas no servidor e no formulário. */

/** Webhook de entrada de um canal. Os de fluxo (/triggers, /workflows) não recebem texto livre. */
export function isSlackChannelUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      u.hostname.toLowerCase() === "hooks.slack.com" &&
      /^\/services\/[^/]+\/[^/]+\/[^/]+\/?$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}

/** ID de membro (perfil → ⋮ → Copiar ID do membro), ex.: U012AB3CD. */
export const SLACK_MEMBER_ID = /^[UW][A-Z0-9]{6,20}$/;

/** Texto vindo dos chamados não pode virar comando do Slack (ex.: "<!channel>" no título). */
export const escapeSlack = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Menções dos técnicos que têm ID cadastrado, sem repetir. */
export function slackMentions(
  technicians: (string | null | undefined)[],
  ids: Record<string, string>,
): string {
  const found = technicians.flatMap((t) =>
    t && Object.hasOwn(ids, t) && SLACK_MEMBER_ID.test(ids[t]) ? [`<@${ids[t]}>`] : [],
  );
  return Array.from(new Set(found)).join(" ");
}
