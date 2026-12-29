import { timingSafeEqual } from "node:crypto";
import { evaluateAlert, type AlertRule } from "../glpi/alerts";
import { priorityRule, type PriorityClientsConfig } from "../glpi/priority-clients";
import { buildScheduledSummary, isDue, type ReportSchedule } from "../glpi/schedule";
import type { Dataset } from "../glpi/types";
import { serverConfig } from "./config.server";
import { getDb, nowIso, readDoc } from "./db.server";
import { autoSyncIfDue } from "./dataset-sync.server";
import { isMailConfigured, sendMail } from "./mail.server";
import { postWebhook } from "./webhook.server";

export function isCronAuthorized(header: string | null): boolean {
  const secret = serverConfig.cronSecret;
  if (!secret || !header) return false;
  const a = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const glpiBaseUrl = () =>
  readDoc<{ glpiBaseUrl?: string }>("refresh_config")?.data?.glpiBaseUrl ?? "";

async function deliver(title: string, text: string, webhookUrl: string, emails: string[]) {
  const messages: string[] = [];
  let ok = 0;
  let fail = 0;
  if (webhookUrl) {
    try {
      await postWebhook(webhookUrl, title, text);
      messages.push("Webhook enviado.");
      ok++;
    } catch (e: any) {
      messages.push(`Falha no webhook: ${e?.message ?? e}`);
      fail++;
    }
  }
  if (emails.length) {
    if (!isMailConfigured()) {
      messages.push("E-mail não enviado: envio não configurado em Configurações → Avisos.");
      fail++;
    } else {
      try {
        await sendMail({ to: emails, subject: title, text });
        messages.push(`E-mail enviado a ${emails.length} destinatário(s).`);
        ok++;
      } catch (e: any) {
        messages.push(`E-mail não enviado: ${e?.message ?? e}`);
        fail++;
      }
    }
  }
  if (!webhookUrl && !emails.length) messages.push("Nenhum destino configurado.");
  const status =
    ok && !fail ? "success" : ok ? "partial" : !webhookUrl && !emails.length ? "skipped" : "error";
  return { status, message: messages.join(" ") };
}

/** Relatórios agendados: última ocorrência prevista, na última hora e ainda não registrada. */
export async function processScheduledReports(now = new Date()) {
  const db = getDb();
  const schedules = readDoc<{ items: ReportSchedule[] }>("report_schedules")?.data?.items ?? [];
  const tickets = readDoc<Dataset>("dataset")?.data?.tickets ?? [];
  const runs = db
    .prepare("SELECT schedule_id AS scheduleId, occurrence FROM report_runs")
    .all() as { scheduleId: string; occurrence: string }[];
  let processed = 0;
  for (const s of schedules) {
    const occ = isDue(s, runs, now);
    if (!occ) continue;
    const summary = buildScheduledSummary(tickets, now, s.name);
    const r = await deliver(s.name, summary.text, s.webhookUrl, s.recipients);
    db.prepare(
      "INSERT OR IGNORE INTO report_runs (id, schedule_id, schedule_name, occurrence, created_at, recipients, status, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(
      `run_${now.getTime().toString(36)}_${s.id}`,
      s.id,
      s.name,
      occ.toISOString(),
      nowIso(),
      JSON.stringify(s.recipients),
      r.status,
      r.message,
    );
    processed++;
  }
  return processed;
}

/** Envia um relatório imediatamente (botão "Enviar agora"). */
export async function sendReportNow(s: ReportSchedule, now = new Date()) {
  const tickets = readDoc<Dataset>("dataset")?.data?.tickets ?? [];
  const summary = buildScheduledSummary(tickets, now, s.name);
  const r = await deliver(s.name, summary.text, s.webhookUrl, s.recipients);
  getDb()
    .prepare(
      "INSERT INTO report_runs (id, schedule_id, schedule_name, occurrence, created_at, recipients, status, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      `manual_${now.getTime().toString(36)}_${s.id}`,
      s.id,
      `${s.name} (manual)`,
      now.toISOString(),
      nowIso(),
      JSON.stringify(s.recipients),
      r.status,
      r.message,
    );
  return r;
}

/** Avalia os alertas e envia os novos avisos. */
export async function processAlerts(now = new Date(), onlyRuleId?: string, force = false) {
  const db = getDb();
  const rules = (readDoc<{ items: AlertRule[] }>("alert_rules")?.data?.items ?? []).filter(
    (r) => !onlyRuleId || r.id === onlyRuleId,
  );
  const tickets = readDoc<Dataset>("dataset")?.data?.tickets ?? [];
  const base = glpiBaseUrl();
  const priority = priorityRule(
    readDoc<Partial<PriorityClientsConfig>>("priority_clients")?.data,
    tickets,
    now.getTime(),
  );
  const results: { rule: string; status: string; message: string }[] = [];
  for (const rule of rules) {
    const state = new Map(
      (
        db
          .prepare("SELECT item_key, notified_at FROM alert_state WHERE rule_id = ?")
          .all(rule.id) as { item_key: string; notified_at: string }[]
      ).map((r) => [r.item_key, r.notified_at]),
    );
    const ev = evaluateAlert(
      force ? { ...rule, active: true } : rule,
      tickets,
      now,
      force ? new Map() : state,
      base,
      priority,
    );
    if (!ev) continue;
    const r = await deliver(ev.title, ev.text, rule.webhookUrl, rule.emails);
    if (r.status === "success" || r.status === "partial") {
      const stmt = db.prepare(
        "INSERT INTO alert_state (rule_id, item_key, notified_at) VALUES (?, ?, ?) ON CONFLICT(rule_id, item_key) DO UPDATE SET notified_at = excluded.notified_at",
      );
      for (const k of ev.keys) stmt.run(rule.id, k, nowIso());
    }
    db.prepare(
      "INSERT INTO alert_events (created_at, rule_id, rule_name, status, message) VALUES (?, ?, ?, ?, ?)",
    ).run(nowIso(), rule.id, rule.name, r.status, `${ev.title}. ${r.message}`.slice(0, 500));
    results.push({ rule: rule.name, status: r.status, message: r.message });
  }
  return results;
}

/** Execução completa do serviço de agendamento. */
export async function runJobs(now = new Date()) {
  const out: Record<string, unknown> = {};
  try {
    out.sync = await autoSyncIfDue(now);
  } catch (e: any) {
    out.sync = `erro: ${e?.message ?? e}`;
  }
  out.reports = await processScheduledReports(now);
  out.alerts = (await processAlerts(now)).length;
  return out;
}
