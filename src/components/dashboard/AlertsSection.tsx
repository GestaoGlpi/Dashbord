import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BellRing, Plus, RefreshCw, RotateCcw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { ALERT_KIND_LABELS, newAlertRule, type AlertKind, type AlertRule } from "@/lib/glpi/alerts";
import { fmtDateTime } from "@/lib/glpi/metrics";
import { listAlertEvents, resetAlertState, testAlertRule } from "@/lib/glpi/report.functions";
import { webhookKind } from "@/lib/glpi/webhook";
import { ALL } from "@/lib/glpi/types";
import { useDashboard } from "./shared";
import { plural } from "@/lib/utils";

const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const STATUS: Record<
  string,
  { label: string; variant: "success" | "warning" | "danger" | "muted" }
> = {
  success: { label: "Enviado", variant: "success" },
  partial: { label: "Parcial", variant: "warning" },
  error: { label: "Erro", variant: "danger" },
  skipped: { label: "Sem destino", variant: "muted" },
};

/** Alertas automáticos (Teams/Slack/e-mail), avaliados pelo servidor a cada 5 minutos. */
export function AlertsSection({ draft }: { draft?: AlertRule | null }) {
  const { options } = useDashboard();
  const doc = useWorkspaceDoc<{ items: AlertRule[] }>("alert_rules");
  const save = useSaveDoc<{ items: AlertRule[] }>("alert_rules");
  const test = useServerFn(testAlertRule);
  const reset = useServerFn(resetAlertState);
  const getEvents = useServerFn(listAlertEvents);
  const events = useQuery({ queryKey: ["alert-events"], queryFn: () => getEvents(), retry: false });
  const items = doc.data?.data?.items ?? [];
  const [editing, setEditing] = React.useState<AlertRule | null>(null);
  const [emailsText, setEmailsText] = React.useState("");
  const [removing, setRemoving] = React.useState<AlertRule | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const edit = (r: AlertRule) => {
    setEditing(r);
    setEmailsText(r.emails.join(", "));
  };

  // rascunho vindo de outra seção (ex.: Clientes prioritários)
  React.useEffect(() => {
    if (!draft) return;
    setEditing(draft);
    setEmailsText(draft.emails.join(", "));
    document.getElementById("sec-alertas")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [draft]);

  const submit = async () => {
    if (!editing) return;
    const emails = emailsText
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const bad = emails.find((e) => !emailOk(e));
    if (bad) return toast.error(`E-mail inválido: ${bad}`);
    if (editing.webhookUrl && !webhookKind(editing.webhookUrl))
      return toast.error("Webhook não reconhecido (Slack ou Microsoft Teams, HTTPS).");
    if (!editing.webhookUrl && !emails.length)
      return toast.error("Informe um webhook ou ao menos um e-mail.");
    const r = { ...editing, name: editing.name.trim() || ALERT_KIND_LABELS[editing.kind], emails };
    await save.mutateAsync({
      items: items.some((x) => x.id === r.id)
        ? items.map((x) => (x.id === r.id ? r : x))
        : [...items, r],
    });
    toast.success("Alerta salvo.");
    setEditing(null);
  };

  const runTest = async (r: AlertRule) => {
    setBusy(r.id);
    try {
      const res = await test({ data: { ruleId: r.id } });
      if (res.status === "success") toast.success(`Aviso enviado: ${res.message}`);
      else if (res.status === "skipped") toast.info(res.message);
      else toast.error(res.message);
      await events.refetch();
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card id="sec-alertas">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-brand" /> Alertas automáticos
        </CardTitle>
        <CardDescription>
          O servidor verifica os chamados a cada 5 minutos e avisa no Teams, Slack ou e-mail. Cada
          chamado é avisado uma única vez por regra. Mantenha a atualização automática ligada para
          os alertas usarem dados recentes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button onClick={() => edit(newAlertRule())}>
          <Plus /> Novo alerta
        </Button>

        {editing && (
          <div className="space-y-3 rounded-xl border bg-muted/40 p-4 animate-fade-in">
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
              <Field label="Equipe">
                <Select
                  value={editing.team ?? ALL}
                  onChange={(v) => setEditing({ ...editing, team: v === ALL ? null : v })}
                  options={[
                    { value: ALL, label: "Todas" },
                    ...options.teams.map((t) => ({ value: t, label: t })),
                  ]}
                />
              </Field>
              <Field label="Quando avisar" className="md:col-span-2">
                <Select
                  value={editing.kind}
                  onChange={(kind) => setEditing({ ...editing, kind })}
                  options={(Object.keys(ALERT_KIND_LABELS) as AlertKind[]).map((k) => ({
                    value: k,
                    label: ALERT_KIND_LABELS[k],
                  }))}
                />
              </Field>
              {(editing.kind === "aging" || editing.kind === "open_queue") && (
                <Field
                  label={
                    editing.kind === "aging" ? "Horas em aberto" : "Limite de chamados em aberto"
                  }
                >
                  <Input
                    type="number"
                    min={1}
                    value={editing.threshold}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        threshold: Math.max(1, Math.trunc(Number(e.target.value) || 1)),
                      })
                    }
                  />
                </Field>
              )}
              {editing.kind === "open_queue" && (
                <Field label="Repetir no máximo a cada (min)">
                  <Input
                    type="number"
                    min={5}
                    value={editing.cooldownMin}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        cooldownMin: Math.max(5, Math.trunc(Number(e.target.value) || 60)),
                      })
                    }
                  />
                </Field>
              )}
              <Field label="Webhook (Teams ou Slack)" className="md:col-span-2">
                <Input
                  value={editing.webhookUrl}
                  onChange={(e) => setEditing({ ...editing, webhookUrl: e.target.value.trim() })}
                  placeholder="https://…webhook.office.com/…"
                />
              </Field>
              <Field label="E-mails" className="md:col-span-2" hint="Separados por vírgula.">
                <Input
                  value={emailsText}
                  onChange={(e) => setEmailsText(e.target.value)}
                  placeholder="suporte@pontestur.com.br"
                />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button onClick={submit} disabled={save.isPending}>
                Salvar alerta
              </Button>
              <Button variant="outline" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {items.length > 0 && (
          <ul className="divide-y rounded-xl border">
            {items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span
                  className={
                    r.active
                      ? "h-2.5 w-2.5 rounded-full bg-success"
                      : "h-2.5 w-2.5 rounded-full bg-muted-foreground/40"
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {ALERT_KIND_LABELS[r.kind]}
                    {r.kind === "aging" && ` · > ${r.threshold} h`}
                    {r.kind === "open_queue" && ` · > ${r.threshold} chamados`}
                    {r.team ? ` · ${r.team}` : " · todas as equipes"}
                    {r.webhookUrl &&
                      ` · ${webhookKind(r.webhookUrl) === "teams" ? "Teams" : "Slack"}`}
                    {r.emails.length > 0 && ` · ${plural(r.emails.length, "e-mail")}`}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => runTest(r)}
                  disabled={busy === r.id}
                  title="Envia agora, ignorando avisos anteriores"
                >
                  {busy === r.id ? <Spinner /> : <Send />} Testar
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Esquecer avisos já enviados"
                  onClick={async () => {
                    await reset({ data: { ruleId: r.id } });
                    toast.success("Histórico de avisos zerado para esta regra.");
                  }}
                >
                  <RotateCcw />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => edit(r)}>
                  Editar
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Excluir"
                  onClick={() => setRemoving(r)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="font-semibold">Últimos avisos</h4>
            <Button size="sm" variant="ghost" onClick={() => events.refetch()}>
              <RefreshCw /> Atualizar
            </Button>
          </div>
          {!events.data?.length ? (
            <p className="text-sm text-muted-foreground">Nenhum aviso enviado ainda.</p>
          ) : (
            <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border text-sm">
              {events.data.map((e) => (
                <li key={e.id} className="flex items-start gap-3 px-3 py-2">
                  <Badge variant={STATUS[e.status]?.variant ?? "muted"}>
                    {STATUS[e.status]?.label ?? e.status}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-muted-foreground">{fmtDateTime(e.createdAt)}</div>
                    <div>{e.message}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Excluir alerta?"
        description={removing?.name}
        confirmLabel="Excluir"
        onConfirm={() => save.mutateAsync({ items: items.filter((x) => x.id !== removing!.id) })}
      />
    </Card>
  );
}
