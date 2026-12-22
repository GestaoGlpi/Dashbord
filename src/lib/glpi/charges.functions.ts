import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { listRecentCharges, listTechnicianCharges, recordCharges } from "../server/charges.server";
import { audit, readSetting, writeSetting } from "../server/db.server";
import { postWebhook, webhookKind } from "../server/webhook.server";

const WEBHOOK_SETTING = "charge_webhook";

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

/** Envia a cobrança ao canal do Teams/Slack configurado e registra. */
export const sendChargeWebhookFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      title: z.string().min(1).max(200),
      text: z.string().min(1).max(8000),
      items: itemsInput,
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("viewer");
    const cfg = readSetting<{ url: string }>(WEBHOOK_SETTING);
    if (!cfg?.url) throw new Error("Nenhum canal do Teams/Slack configurado para cobranças.");
    await postWebhook(cfg.url, data.title, `${data.text}\n\n— enviado por ${me.label}`);
    recordCharges(me, "webhook", data.items);
    audit(me.id, me.label, "ticket_charge", data.items.map((i) => `#${i.ticketId}`).join(", "), {
      channel: "webhook",
      tickets: data.items.length,
    });
    return { ok: true as const };
  });

/** Se há canal configurado (sem expor a URL a visualizadores). */
export const getChargeWebhookFn = createServerFn({ method: "GET" }).handler(async () => {
  const me = requireUser("viewer");
  const cfg = readSetting<{ url: string }>(WEBHOOK_SETTING);
  const kind = cfg?.url ? webhookKind(cfg.url) : null;
  return {
    configured: !!kind,
    kind,
    // a URL contém o segredo do canal: só administradores a veem
    url: me.role === "admin" ? (cfg?.url ?? "") : "",
  };
});

export const saveChargeWebhookFn = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().max(2000) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const url = data.url.trim();
    if (url && !webhookKind(url))
      throw new Error("Use uma URL HTTPS de webhook do Microsoft Teams ou do Slack.");
    writeSetting(WEBHOOK_SETTING, { url });
    audit(me.id, me.label, "charge_webhook_updated", url ? (webhookKind(url) ?? null) : "removido");
    return { ok: true as const };
  });
