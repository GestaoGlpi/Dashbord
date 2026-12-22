import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Megaphone, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { useChargeConfig, useChargeWebhook } from "@/hooks/use-charges";
import { useSaveDoc } from "@/hooks/use-workspace";
import { CHARGE_VARIABLES, DEFAULT_CHARGE_CONFIG, type ChargeConfig } from "@/lib/glpi/charges";
import { saveChargeWebhookFn } from "@/lib/glpi/charges.functions";
import { webhookKind } from "@/lib/glpi/webhook";

const textareaClass =
  "w-full resize-y rounded-lg border border-input bg-card p-3 font-mono text-[13px] leading-relaxed shadow-xs focus-visible:border-brand focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand/15";

/** Configurações → Avisos → Cobrança de chamados: limites, modelos de mensagem e canal do Teams/Slack. */
export function ChargeSettingsSection() {
  const current = useChargeConfig();
  const save = useSaveDoc<ChargeConfig>("charge_config");
  const [cfg, setCfg] = React.useState<ChargeConfig>(current);
  React.useEffect(() => setCfg(current), [current]);
  const webhook = useChargeWebhook();
  const saveWebhook = useServerFn(saveChargeWebhookFn);
  const qc = useQueryClient();
  const [hook, setHook] = React.useState("");
  React.useEffect(() => setHook(webhook.data?.url ?? ""), [webhook.data?.url]);
  const [savingHook, setSavingHook] = React.useState(false);

  const num = (k: keyof ChargeConfig, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input
        type="number"
        min={0}
        step="any"
        value={String(cfg[k])}
        onChange={(e) => setCfg({ ...cfg, [k]: Math.max(0, Number(e.target.value) || 0) })}
      />
    </Field>
  );

  const submit = async () => {
    if (cfg.staleCriticalHours < cfg.staleAttentionHours)
      return toast.error("O limite crítico de 'sem atualização' deve ser maior que o de atenção.");
    if (cfg.firstResponseCriticalHours < cfg.firstResponseAttentionHours)
      return toast.error("O limite crítico de 'sem 1ª resposta' deve ser maior que o de atenção.");
    try {
      await save.mutateAsync(cfg);
      toast.success("Regras de cobrança salvas.");
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    }
  };

  const submitHook = async () => {
    if (hook.trim() && !webhookKind(hook.trim()))
      return toast.error("Use uma URL HTTPS de webhook do Microsoft Teams ou do Slack.");
    setSavingHook(true);
    try {
      await saveWebhook({ data: { url: hook.trim() } });
      await qc.invalidateQueries({ queryKey: ["charges", "webhook"] });
      toast.success(hook.trim() ? "Canal de cobrança salvo." : "Canal de cobrança removido.");
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setSavingHook(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Megaphone className="h-4 w-4 text-brand" /> Cobrança de chamados
        </CardTitle>
        <CardDescription>
          Quando um chamado em aberto vira "Atenção" (amarelo) ou "Crítico" (vermelho), e o texto
          sugerido ao cobrar. Valores em horas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {num("staleAttentionHours", "Sem atualização · atenção")}
          {num("staleCriticalHours", "Sem atualização · crítico")}
          {num("firstResponseAttentionHours", "Sem 1ª resposta · atenção")}
          {num("firstResponseCriticalHours", "Sem 1ª resposta · crítico")}
          {num("slaWarningPct", "SLA · atenção a partir de (%)", "do prazo já consumido")}
          {num("cooldownHours", "Intervalo entre cobranças", "aviso de cobrança recente")}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={cfg.ignorePending}
            onCheckedChange={(v) => setCfg({ ...cfg, ignorePending: v })}
          />
          Chamados "Pendente" no GLPI (aguardando o solicitante) não contam como parados
        </label>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Variáveis:
            {CHARGE_VARIABLES.map((v) => (
              <Badge key={v.key} variant="muted" title={v.label} className="font-mono">
                {`{${v.key}}`}
              </Badge>
            ))}
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            <Field label="Mensagem de um chamado">
              <textarea
                className={textareaClass}
                rows={11}
                value={cfg.template}
                onChange={(e) => setCfg({ ...cfg, template: e.target.value })}
              />
            </Field>
            <div className="space-y-3">
              <Field label="Mensagem em lote (use {lista} e {tecnico})">
                <textarea
                  className={textareaClass}
                  rows={6}
                  value={cfg.batchTemplate}
                  onChange={(e) => setCfg({ ...cfg, batchTemplate: e.target.value })}
                />
              </Field>
              <Field label="Linha de cada chamado no lote">
                <textarea
                  className={textareaClass}
                  rows={3}
                  value={cfg.batchItemTemplate}
                  onChange={(e) => setCfg({ ...cfg, batchItemTemplate: e.target.value })}
                />
              </Field>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending ? <Spinner /> : <Save />} Salvar regras
          </Button>
          <Button variant="ghost" onClick={() => setCfg(DEFAULT_CHARGE_CONFIG)}>
            <RotateCcw /> Restaurar padrão
          </Button>
        </div>

        <div className="space-y-2 border-t pt-4">
          <Field
            label="Canal do Teams ou Slack para cobranças (opcional)"
            hint="URL do webhook de entrada. Fica guardada só no servidor; quem cobra vê apenas o botão de envio."
          >
            <div className="flex gap-2">
              <Input
                value={hook}
                onChange={(e) => setHook(e.target.value)}
                placeholder="https://….webhook.office.com/… ou https://hooks.slack.com/…"
                spellCheck={false}
                autoComplete="off"
              />
              <Button variant="secondary" onClick={submitHook} disabled={savingHook}>
                {savingHook ? <Spinner /> : <Save />} Salvar canal
              </Button>
            </div>
          </Field>
          {webhook.data?.configured && (
            <Badge variant="success">
              Canal configurado ({webhook.data.kind === "slack" ? "Slack" : "Teams"})
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
