import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { isMailConfigured } from "../server/config.server";
import { audit, getDb, readDoc } from "../server/db.server";
import { processAlerts, sendReportNow } from "../server/jobs.server";
import { sendMail } from "../server/mail.server";
import { postWebhook } from "../server/webhook.server";
import type { ReportRun, ReportSchedule } from "./schedule";

export { webhookKind } from "./webhook";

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
    const me = requireUser("admin");
    const kind = await postWebhook(data.url, data.title, data.text);
    audit(me.id, me.label, "report_sent", data.title, { kind });
    return { ok: true as const, kind };
  });

/** Envio manual de resumo por e-mail (pelo servidor, via SMTP). */
export const sendReportEmail = createServerFn({ method: "POST" })
  .validator(
    z.object({
      to: z.array(z.string().email()).min(1).max(50),
      title: z.string().max(200),
      text: z.string().max(20_000),
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    await sendMail({ to: data.to, subject: data.title, text: data.text });
    audit(me.id, me.label, "report_sent", data.title, {
      kind: "email",
      recipients: data.to.length,
    });
    return { ok: true as const };
  });

export const getMailStatus = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("viewer");
  return { configured: isMailConfigured() };
});

export const listReportRuns = createServerFn({ method: "GET" }).handler(
  async (): Promise<ReportRun[]> => {
    requireUser("admin");
    const rows = getDb()
      .prepare("SELECT * FROM report_runs ORDER BY created_at DESC LIMIT 200")
      .all() as {
      id: string;
      schedule_id: string;
      schedule_name: string | null;
      occurrence: string;
      created_at: string;
      recipients: string;
      status: ReportRun["status"];
      message: string | null;
    }[];
    return rows.map((r) => ({
      id: r.id,
      scheduleId: r.schedule_id,
      scheduleName: r.schedule_name ?? "",
      occurrence: r.occurrence,
      createdAt: r.created_at,
      recipients: JSON.parse(r.recipients) as string[],
      status: r.status,
      message: r.message ?? "",
    }));
  },
);

/** Envia agora um agendamento salvo (webhook e/ou e-mail). */
export const sendScheduleNow = createServerFn({ method: "POST" })
  .validator(z.object({ scheduleId: z.string().max(100) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const s = (readDoc<{ items: ReportSchedule[] }>("report_schedules")?.data?.items ?? []).find(
      (x) => x.id === data.scheduleId,
    );
    if (!s) throw new Error("Agendamento não encontrado. Salve-o antes de enviar.");
    const r = await sendReportNow(s);
    audit(me.id, me.label, "report_sent", s.name, { manual: true, status: r.status });
    return r;
  });

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export const listAlertEvents = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  return getDb()
    .prepare(
      "SELECT id, created_at AS createdAt, rule_id AS ruleId, rule_name AS ruleName, status, message FROM alert_events ORDER BY id DESC LIMIT 200",
    )
    .all() as {
    id: number;
    createdAt: string;
    ruleId: string;
    ruleName: string;
    status: string;
    message: string;
  }[];
});

/** Testa uma regra salva agora (ignora o histórico de avisos já enviados). */
export const testAlertRule = createServerFn({ method: "POST" })
  .validator(z.object({ ruleId: z.string().max(100) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const res = await processAlerts(new Date(), data.ruleId, true);
    audit(me.id, me.label, "alert_test", data.ruleId);
    return (
      res[0] ?? {
        rule: "",
        status: "skipped",
        message: "Nenhum chamado atende à regra neste momento.",
      }
    );
  });

/** Zera o histórico de avisos de uma regra (os chamados voltam a ser avisados). */
export const resetAlertState = createServerFn({ method: "POST" })
  .validator(z.object({ ruleId: z.string().max(100) }))
  .handler(async ({ data }) => {
    requireUser("admin");
    getDb().prepare("DELETE FROM alert_state WHERE rule_id = ?").run(data.ruleId);
    return { ok: true as const };
  });
