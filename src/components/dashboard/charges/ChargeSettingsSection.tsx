import * as React from "react";
import { Megaphone, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { useChargeConfig } from "@/hooks/use-charges";
import { useSaveDoc } from "@/hooks/use-workspace";
import { CHARGE_VARIABLES, DEFAULT_CHARGE_CONFIG, type ChargeConfig } from "@/lib/glpi/charges";

const textareaClass =
  "w-full resize-y rounded-lg border border-input bg-card p-3 font-mono text-[13px] leading-relaxed shadow-xs focus-visible:border-brand focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand/15";

/** Configurações → Avisos → Cobrança de chamados: limites e modelos de mensagem. */
export function ChargeSettingsSection() {
  const current = useChargeConfig();
  const save = useSaveDoc<ChargeConfig>("charge_config");
  const [cfg, setCfg] = React.useState<ChargeConfig>(current);
  React.useEffect(() => setCfg(current), [current]);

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
      </CardContent>
    </Card>
  );
}
