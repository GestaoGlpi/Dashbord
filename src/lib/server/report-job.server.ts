import { timingSafeEqual } from "node:crypto";
import { readJson, writeJson } from "./file-store.server";
import {
  postWebhook,
  REPORT_RUNS_FILE,
  REPORT_SOURCE_FILE,
  type ReportSource,
} from "../glpi/report.functions";
import { buildScheduledSummary, isDue, type ReportRun } from "../glpi/schedule";

export function isCronAuthorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const given = header.replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Processa os agendamentos: usa a última ocorrência prevista, verifica se ocorreu
 * na última hora e se ainda não foi registrada. Resume os últimos 30 dias dos dados
 * publicados (não executa sincronização GLPI nem gráficos SQL antes do envio).
 */
export async function processScheduledReports(now = new Date()) {
  const source = await readJson<ReportSource>(REPORT_SOURCE_FILE);
  if (!source) return { processed: 0, message: "Nenhum agendamento publicado." };
  const runs = (await readJson<ReportRun[]>(REPORT_RUNS_FILE)) ?? [];
  const created: ReportRun[] = [];
  for (const s of source.schedules) {
    const occ = isDue(s, runs, now);
    if (!occ) continue;
    const summary = buildScheduledSummary(source.tickets, now, s.name);
    const messages: string[] = [];
    let okCount = 0;
    let failCount = 0;
    if (s.webhookUrl) {
      try {
        await postWebhook(s.webhookUrl, s.name, summary.text);
        messages.push("Webhook enviado.");
        okCount++;
      } catch (e: any) {
        messages.push(`Falha no webhook: ${e?.message ?? e}`);
        failCount++;
      }
    }
    if (s.recipients.length) {
      messages.push("E-mail não enviado: o domínio de envio ainda não está configurado.");
      failCount++;
    }
    if (!s.webhookUrl && !s.recipients.length) messages.push("Nenhum destino configurado.");
    created.push({
      id: `run_${now.getTime().toString(36)}_${s.id}`,
      scheduleId: s.id,
      scheduleName: s.name,
      occurrence: occ.toISOString(),
      createdAt: now.toISOString(),
      recipients: s.recipients,
      status:
        okCount && !failCount
          ? "success"
          : okCount
            ? "partial"
            : !s.webhookUrl && !s.recipients.length
              ? "skipped"
              : "error",
      message: messages.join(" "),
    });
  }
  if (created.length) await writeJson(REPORT_RUNS_FILE, [...created, ...runs].slice(0, 1000));
  return { processed: created.length, runs: created };
}
