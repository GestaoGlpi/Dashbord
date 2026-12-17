import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarClock, Plus, RefreshCw, Send, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { fmtDateTime } from "@/lib/glpi/metrics";
import {
  listReportRuns,
  publishReportSource,
  sendReportWebhook,
  webhookKind,
} from "@/lib/glpi/report.functions";
import {
  buildScheduledSummary,
  FREQUENCY_LABELS,
  lastOccurrence,
  newSchedule,
  WEEKDAYS,
  type Frequency,
  type ReportSchedule,
} from "@/lib/glpi/schedule";
import { recordActivity } from "@/lib/workspace";
import { useDashboard } from "./shared";

const RUN_STATUS: Record<
  string,
  { label: string; variant: "success" | "warning" | "danger" | "muted" }
> = {
  success: { label: "Sucesso", variant: "success" },
  partial: { label: "Parcial", variant: "warning" },
  error: { label: "Erro", variant: "danger" },
  skipped: { label: "Ignorado", variant: "muted" },
};

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function ScheduleSection() {
  const { allTickets, dataset } = useDashboard();
  const doc = useWorkspaceDoc<{ items: ReportSchedule[] }>("report_schedules");
  const save = useSaveDoc<{ items: ReportSchedule[] }>("report_schedules");
  const publish = useServerFn(publishReportSource);
  const sendNow = useServerFn(sendReportWebhook);
  const getRuns = useServerFn(listReportRuns);
  const runs = useQuery({ queryKey: ["report-runs"], queryFn: () => getRuns(), retry: false });
  const items = doc.data?.data?.items ?? [];
  const [editing, setEditing] = React.useState<ReportSchedule | null>(null);
  const [recipientsText, setRecipientsText] = React.useState("");
  const [removing, setRemoving] = React.useState<ReportSchedule | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const edit = (s: ReportSchedule) => {
    setEditing(s);
    setRecipientsText(s.recipients.join(", "));
  };

  const persist = async (next: ReportSchedule[]) => {
    await save.mutateAsync({ items: next });
    try {
      await publish({ data: { schedules: next, tickets: allTickets } });
    } catch (e: any) {
      toast.warning(
        `Agendamentos salvos, mas não publicados para o serviço de agendamento: ${e?.message ?? e}`,
      );
    }
  };

  const submit = async () => {
    if (!editing) return;
    const recipients = recipientsText
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const bad = recipients.find((r) => !emailOk(r));
    if (bad) return toast.error(`E-mail inválido: ${bad}`);
    if (editing.webhookUrl && !webhookKind(editing.webhookUrl))
      return toast.error("Webhook não reconhecido (use Slack ou Microsoft Teams, HTTPS).");
    if (!editing.name.trim()) return toast.error("Informe o nome.");
    const s = { ...editing, name: editing.name.trim(), recipients };
    setBusy("save");
    try {
      await persist(
        items.some((x) => x.id === s.id)
          ? items.map((x) => (x.id === s.id ? s : x))
          : [...items, s],
      );
      toast.success("Agendamento salvo.");
      setEditing(null);
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setBusy(null);
    }
  };

  const testSend = async (s: ReportSchedule) => {
    if (!s.webhookUrl)
      return toast.info(
        "Este agendamento não possui webhook. O envio por e-mail ainda não está disponível.",
      );
    setBusy(s.id);
    try {
      const summary = buildScheduledSummary(allTickets, new Date(dataset.referenceDate), s.name);
      await sendNow({ data: { url: s.webhookUrl, title: s.name, text: summary.text } });
      await recordActivity("report_sent", s.name, { manual: true });
      toast.success("Resumo enviado ao webhook.");
    } catch (e: any) {
      toast.error(`Falha: ${e?.message ?? e}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-brand" /> Agendamento de relatórios
        </CardTitle>
        <CardDescription>
          Resumo dos <b>últimos 30 dias</b> da lista compartilhada: total, dentro do SLA, tempo
          médio de solução e categorias críticas. Não executa sincronização GLPI nem gráficos SQL
          antes do envio.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Notice variant="warning" title="Antes de usar">
          O serviço externo de agendamento deve chamar <code>POST /api/public/jobs/reports</code>{" "}
          com <code>Authorization: Bearer CRON_SECRET</code> (recomendado: a cada 5 minutos). O
          envio automático por e-mail ainda não está completo — será registrado como não enviado
          porque o domínio de envio não está configurado. Atenção: o “dentro do SLA” do relatório
          usa todos os chamados do período como denominador, diferente do KPI principal (somente
          solucionados).
        </Notice>

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => edit(newSchedule())}>
            <Plus /> Novo agendamento
          </Button>
          <Button
            variant="outline"
            disabled={!items.length || busy === "publish"}
            onClick={async () => {
              setBusy("publish");
              try {
                const r = await publish({ data: { schedules: items, tickets: allTickets } });
                toast.success(
                  `Dados publicados para o agendamento (${r.tickets} chamados dos últimos 30 dias).`,
                );
              } catch (e: any) {
                toast.error(e?.message);
              } finally {
                setBusy(null);
              }
            }}
          >
            <UploadCloud /> Publicar dados atuais
          </Button>
        </div>

        {editing && (
          <div className="space-y-3 rounded-lg border bg-muted/40 p-4">
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="Nome" className="md:col-span-2">
                <Input
                  value={editing.name}
                  maxLength={120}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </Field>
              <Field label="Ativo">
                <div className="flex h-9 items-center">
                  <Switch
                    checked={editing.active}
                    onCheckedChange={(active) => setEditing({ ...editing, active })}
                  />
                </div>
              </Field>
              <Field label="Frequência">
                <Select
                  value={editing.frequency}
                  onChange={(frequency) => setEditing({ ...editing, frequency })}
                  options={(Object.keys(FREQUENCY_LABELS) as Frequency[]).map((k) => ({
                    value: k,
                    label: FREQUENCY_LABELS[k],
                  }))}
                />
              </Field>
              <Field label="Horário (Brasília, UTC-3)">
                <Input
                  type="time"
                  value={editing.time}
                  onChange={(e) => setEditing({ ...editing, time: e.target.value || "08:00" })}
                />
              </Field>
              {editing.frequency === "weekly" && (
                <Field label="Dia da semana">
                  <Select
                    value={String(editing.weekday)}
                    onChange={(v) => setEditing({ ...editing, weekday: Number(v) })}
                    options={WEEKDAYS.map((d, i) => ({ value: String(i), label: d }))}
                  />
                </Field>
              )}
              {editing.frequency === "monthly" && (
                <Field label="Dia do mês" hint="Em meses mais curtos, usa o último dia.">
                  <Input
                    type="number"
                    min={1}
                    max={31}
                    value={editing.monthDay}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        monthDay: Math.min(
                          31,
                          Math.max(1, Math.trunc(Number(e.target.value) || 1)),
                        ),
                      })
                    }
                  />
                </Field>
              )}
              <Field
                label="Destinatários de e-mail"
                className="md:col-span-2"
                hint="Separados por vírgula."
              >
                <Input
                  value={recipientsText}
                  onChange={(e) => setRecipientsText(e.target.value)}
                  placeholder="diretoria@pontestur.com.br"
                />
              </Field>
              <Field label="Webhook (Slack ou Teams)" className="md:col-span-2">
                <Input
                  value={editing.webhookUrl}
                  onChange={(e) => setEditing({ ...editing, webhookUrl: e.target.value.trim() })}
                  placeholder="https://hooks.slack.com/services/…"
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button onClick={submit} disabled={busy === "save"}>
                {busy === "save" && <Spinner />} Salvar agendamento
              </Button>
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {items.length > 0 && (
          <Table>
            <THead>
              <tr>
                <TH>Nome</TH>
                <TH>Frequência</TH>
                <TH>Última ocorrência prevista</TH>
                <TH>Destinos</TH>
                <TH>Status</TH>
                <TH />
              </tr>
            </THead>
            <TBody>
              {items.map((s) => (
                <TR key={s.id}>
                  <TD className="font-medium">{s.name}</TD>
                  <TD>
                    {FREQUENCY_LABELS[s.frequency]} · {s.time}
                    {s.frequency === "weekly" && ` · ${WEEKDAYS[s.weekday]}`}
                    {s.frequency === "monthly" && ` · dia ${s.monthDay}`}
                  </TD>
                  <TD>{fmtDateTime(lastOccurrence(s).toISOString())}</TD>
                  <TD className="text-xs">
                    {s.webhookUrl && (
                      <Badge variant="outline">
                        {webhookKind(s.webhookUrl) === "teams" ? "Teams" : "Slack"}
                      </Badge>
                    )}{" "}
                    {s.recipients.length > 0 && (
                      <Badge variant="outline">{s.recipients.length} e-mail(s)</Badge>
                    )}
                  </TD>
                  <TD>
                    {s.active ? (
                      <Badge variant="success">Ativo</Badge>
                    ) : (
                      <Badge variant="muted">Inativo</Badge>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => testSend(s)}
                      disabled={busy === s.id}
                      title="Enviar agora ao webhook"
                    >
                      {busy === s.id ? <Spinner /> : <Send />}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => edit(s)}>
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setRemoving(s)}
                      title="Excluir"
                    >
                      <Trash2 />
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-semibold">Registro de execuções</h4>
            <Button size="sm" variant="ghost" onClick={() => runs.refetch()}>
              <RefreshCw /> Atualizar
            </Button>
          </div>
          {runs.error ? (
            <Notice variant="danger">{(runs.error as Error).message}</Notice>
          ) : !runs.data?.length ? (
            <p className="text-sm text-muted-foreground">Nenhuma execução registrada.</p>
          ) : (
            <div className="max-h-72 overflow-auto rounded-lg border">
              <Table>
                <THead>
                  <tr>
                    <TH>Quando</TH>
                    <TH>Agendamento</TH>
                    <TH>Destinatários</TH>
                    <TH>Status</TH>
                    <TH>Mensagem</TH>
                  </tr>
                </THead>
                <TBody>
                  {runs.data.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</TD>
                      <TD>{r.scheduleName}</TD>
                      <TD className="text-xs">{r.recipients.join(", ") || "—"}</TD>
                      <TD>
                        <Badge variant={RUN_STATUS[r.status]?.variant ?? "muted"}>
                          {RUN_STATUS[r.status]?.label ?? r.status}
                        </Badge>
                      </TD>
                      <TD className="text-xs">{r.message}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </div>
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Excluir agendamento?"
        description={removing?.name}
        confirmLabel="Excluir"
        onConfirm={() => persist(items.filter((x) => x.id !== removing!.id))}
      />
    </Card>
  );
}
