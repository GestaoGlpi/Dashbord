import * as React from "react";
import { Timer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { DEFAULT_REFRESH, type RefreshConfig } from "@/hooks/use-dashboard-refresh";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { glpiTicketUrl, normalizeGlpiBaseUrl } from "@/lib/glpi/operations";

export function RefreshSettings() {
  const doc = useWorkspaceDoc<RefreshConfig>("refresh_config");
  const save = useSaveDoc<RefreshConfig>("refresh_config");
  const [cfg, setCfg] = React.useState<RefreshConfig>(DEFAULT_REFRESH);
  React.useEffect(() => {
    if (doc.data?.data) setCfg({ ...DEFAULT_REFRESH, ...doc.data.data });
  }, [doc.data]);

  const sample = glpiTicketUrl(cfg.glpiBaseUrl, 12345);
  const invalidUrl = !!cfg.glpiBaseUrl && !sample;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-brand" /> Atualização e links de chamados
        </CardTitle>
        <CardDescription>
          Intervalo padrão para quem ainda não escolheu no cabeçalho (cada pessoa pode mudar o seu
          em "Auto"). É um temporizador no navegador: depende da aplicação aberta e não equivale a
          uma sincronização permanente do GLPI no servidor.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Atualização automática (padrão)">
            <Select
              value={String(cfg.intervalMin)}
              onChange={(v) =>
                setCfg({ ...cfg, intervalMin: Number(v) as RefreshConfig["intervalMin"] })
              }
              options={[
                { value: "0", label: "A cada 5 minutos (padrão)" },
                { value: "1", label: "A cada minuto" },
                { value: "15", label: "A cada 15 minutos" },
                { value: "30", label: "A cada 30 minutos" },
                { value: "60", label: "A cada 60 minutos" },
              ]}
            />
          </Field>
          <Field
            label="URL base do GLPI (abertura dos chamados)"
            className="md:col-span-2"
            hint={
              invalidUrl ? (
                <span className="text-danger">Use uma URL HTTP ou HTTPS.</span>
              ) : sample ? (
                `Exemplo: ${sample}`
              ) : undefined
            }
          >
            <Input
              value={cfg.glpiBaseUrl}
              placeholder="https://glpi.pontestur.com.br"
              onChange={(e) => setCfg({ ...cfg, glpiBaseUrl: e.target.value.trim() })}
            />
          </Field>
        </div>
        <Button
          disabled={invalidUrl || save.isPending}
          onClick={async () => {
            try {
              // guarda só o endereço do GLPI (descarta token e caminhos colados por engano)
              const base = cfg.glpiBaseUrl
                ? (normalizeGlpiBaseUrl(cfg.glpiBaseUrl) ?? cfg.glpiBaseUrl)
                : "";
              if (base !== cfg.glpiBaseUrl) {
                setCfg({ ...cfg, glpiBaseUrl: base });
                toast.info(`URL ajustada para o endereço do GLPI: ${base}`);
              }
              await save.mutateAsync({ ...cfg, glpiBaseUrl: base });
              toast.success("Configuração de atualização salva.");
            } catch (e: any) {
              toast.error(e?.message);
            }
          }}
        >
          Salvar
        </Button>
      </CardContent>
    </Card>
  );
}
