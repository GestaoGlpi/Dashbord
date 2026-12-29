import { slackMentions } from "../glpi/slack";
import { readSetting, writeSetting } from "./db.server";
import { postWebhook, webhookKind } from "./webhook.server";

const SETTING = "charge_webhook";

export type ChargeChannelKind = "slack" | "teams";

export interface ChargeChannels {
  slack: string;
  teams: string;
  /** Técnico → ID de membro do Slack, para mencioná-lo na cobrança. */
  mentions: Record<string, string>;
}

/** Canais de cobrança. Aceita o formato antigo, de um canal só ({ url }). */
export function readChargeChannels(): ChargeChannels {
  const v = readSetting<Partial<ChargeChannels> & { url?: string }>(SETTING) ?? {};
  const old = v.url ? webhookKind(v.url) : null;
  return {
    slack: v.slack ?? (old === "slack" ? v.url! : ""),
    teams: v.teams ?? (old === "teams" ? v.url! : ""),
    mentions: v.mentions ?? {},
  };
}

export const saveChargeChannels = (c: ChargeChannels) => writeSetting(SETTING, c);

export const CHANNEL_NAMES: Record<ChargeChannelKind, string> = {
  slack: "Slack",
  teams: "Teams",
};

/** Publica no canal; no Slack, menciona os técnicos com ID cadastrado. */
export async function postToChargeChannel(
  kind: ChargeChannelKind,
  title: string,
  text: string,
  technicians: (string | null | undefined)[] = [],
) {
  const c = readChargeChannels();
  if (!c[kind])
    throw new Error(
      `O canal do ${CHANNEL_NAMES[kind]} não está configurado em Configurações → Avisos.`,
    );
  const mentions = kind === "slack" ? slackMentions(technicians, c.mentions) : "";
  await postWebhook(c[kind], title, text, mentions);
}
