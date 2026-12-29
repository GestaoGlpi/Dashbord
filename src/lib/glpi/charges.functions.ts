import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { listRecentCharges, listTechnicianCharges, recordCharges } from "../server/charges.server";
import {
  CHANNEL_NAMES,
  postToChargeChannel,
  readChargeChannels,
  saveChargeChannels,
} from "../server/charge-channels.server";
import { audit } from "../server/db.server";
import { webhookKind } from "../server/webhook.server";
import { isSlackChannelUrl, SLACK_MEMBER_ID } from "./slack";

const channelKind = z.enum(["slack", "teams"]);

const itemsInput = z
  .array(
    z.object({
      ticketId: z.number().int().positive(),
      technician: z.string().max(200).nullable().optional(),
      team: z.string().max(200).nullable().optional(),
    }),
  )
  .min(1)
  .max(200);

/** Última cobrança de cada chamado (qualquer usuário com acesso ao painel). */
export const listChargesFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("viewer");
  return listRecentCharges();
});

/** Histórico de cobranças de um técnico (até um ano). */
export const listTechnicianChargesFn = createServerFn({ method: "GET" })
  .validator(z.object({ technician: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    requireUser("viewer");
    return listTechnicianCharges(data.technician);
  });

/** Registra cobranças feitas fora do painel (texto copiado ou e-mail aberto). */
export const recordChargesFn = createServerFn({ method: "POST" })
  .validator(z.object({ channel: z.enum(["copy", "email"]), items: itemsInput }))
  .handler(async ({ data }) => {
    const me = requireUser("viewer");
    recordCharges(me, data.channel, data.items);
    audit(me.id, me.label, "ticket_charge", data.items.map((i) => `#${i.ticketId}`).join(", "), {
      channel: data.channel,
      tickets: data.items.length,
    });
    return { ok: true as const };
  });

/** Envia a cobrança ao canal do Slack ou do Teams e registra. */
export const sendChargeFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      channel: channelKind,
      title: z.string().min(1).max(200),
      text: z.string().min(1).max(8000),
      items: itemsInput,
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("viewer");
    await postToChargeChannel(
      data.channel,
      data.title,
      `${data.text}\n\n— enviado por ${me.label}`,
      data.items.map((i) => i.technician),
    );
    recordCharges(me, data.channel, data.items);
    audit(me.id, me.label, "ticket_charge", data.items.map((i) => `#${i.ticketId}`).join(", "), {
      channel: data.channel,
      tickets: data.items.length,
    });
    return { ok: true as const };
  });

/** Canais configurados. Os links contêm o segredo do canal: só administradores os recebem. */
export const getChargeChannelsFn = createServerFn({ method: "GET" }).handler(async () => {
  const me = requireUser("viewer");
  const c = readChargeChannels();
  return {
    slack: !!c.slack,
    teams: !!c.teams,
    /** Técnicos que serão mencionados no Slack. */
    mentioned: Object.keys(c.mentions),
    admin: me.role === "admin" ? c : null,
  };
});

export const saveChargeChannelsFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      slack: z
        .string()
        .trim()
        .max(2000)
        .refine((u) => !u || isSlackChannelUrl(u), {
          message: "O link do Slack deve começar com https://hooks.slack.com/services/.",
        }),
      teams: z
        .string()
        .trim()
        .max(2000)
        .refine((u) => !u || webhookKind(u) === "teams", {
          message: "Use uma URL HTTPS de webhook do Microsoft Teams.",
        }),
      mentions: z.record(z.string().min(1).max(200), z.string().regex(SLACK_MEMBER_ID)),
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    saveChargeChannels(data);
    audit(
      me.id,
      me.label,
      "charge_webhook_updated",
      (["slack", "teams"] as const)
        .filter((k) => data[k])
        .map((k) => CHANNEL_NAMES[k])
        .join(", ") || "removido",
    );
    return { ok: true as const };
  });

/** Mensagem de teste no canal salvo (não registra cobrança). */
export const testChargeChannelFn = createServerFn({ method: "POST" })
  .validator(z.object({ channel: channelKind }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    await postToChargeChannel(
      data.channel,
      "Teste do Painel Executivo GLPI",
      `Teste do Painel Executivo GLPI: as cobranças de chamados vão chegar aqui.\n\n— enviado por ${me.label}`,
    );
    return { ok: true as const };
  });
