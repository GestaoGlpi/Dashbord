import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readJson, writeJson } from "../server/file-store.server";
import { assertServerAccess } from "../server/guard.server";
import type { ReportRun, ReportSchedule } from "./schedule";
import type { Ticket } from "./types";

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

/** Envio manual de resumo a Slack/Teams (pelo servidor). */
export const sendReportWebhook = createServerFn({ method: "POST" })
  .validator(
    z.object({
      url: z.string().url().max(2000),
      title: z.string().max(200),
      text: z.string().max(20_000),
    }),
  )
  .handler(async ({ data }) => {
    assertServerAccess("admin");
    const kind = await postWebhook(data.url, data.title, data.text);
    return { ok: true as const, kind };
  });

// ---------------------------------------------------------------------------
// Fonte de dados do serviço de agendamento (fase sem banco)
// ---------------------------------------------------------------------------

export interface ReportSource {
  schedules: ReportSchedule[];
  tickets: Ticket[];
  updatedAt: string;
}

export const REPORT_SOURCE_FILE = "report-source";
export const REPORT_RUNS_FILE = "report-runs";

/**
 * Publica no servidor os agendamentos e os chamados dos últimos 30 dias para
 * que o endereço de cron consiga gerar os relatórios sem o navegador aberto.
 */
export const publishReportSource = createServerFn({ method: "POST" })
  .validator((d: { schedules: ReportSchedule[]; tickets: Ticket[] }) => {
    if (!d || !Array.isArray(d.schedules) || !Array.isArray(d.tickets))
      throw new Error("Dados inválidos.");
    return d;
  })
  .handler(async ({ data }) => {
    assertServerAccess("admin");
    const from = Date.now() - 31 * 86_400_000;
    const tickets = data.tickets.filter((t) => new Date(t.openedAt).getTime() >= from);
    await writeJson(REPORT_SOURCE_FILE, {
      schedules: data.schedules,
      tickets,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true as const, tickets: tickets.length };
  });

export const listReportRuns = createServerFn({ method: "GET" }).handler(async () => {
  assertServerAccess("admin");
  return (await readJson<ReportRun[]>(REPORT_RUNS_FILE)) ?? [];
});
