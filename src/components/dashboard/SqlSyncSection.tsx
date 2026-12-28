import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DatabaseZap, RefreshCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { fmtDateTime, fmtNumber } from "@/lib/glpi/metrics";
import { getSqlSyncConfigFn, runSqlSyncFn, saveSqlSyncConfigFn } from "@/lib/glpi/sync.functions";
import { useDashboard } from "./shared";
import { plural } from "@/lib/utils";

/**
 * Indicadores automáticos direto do banco do GLPI: sem CSV, com reaberturas
 * (soluções recusadas) e prazo do SLA do próprio GLPI.
 */
export function SqlSyncSection() {
  const qc = useQueryClient();
  const { dataset } = useDashboard();
  const get = useServerFn(getSqlSyncConfigFn);
  const save = useServerFn(saveSqlSyncConfigFn);
  const run = useServerFn(runSqlSyncFn);
  const q = useQuery({ queryKey: ["sql-sync"], queryFn: () => get(), retry: false });
  const [cfg, setCfg] = React.useState<{
    months: number;
    useGlpiSla: boolean;
    tzOffset: string;
    autoMinutes: 0 | 5 | 15 | 30 | 60;
  } | null>(null);
  const [busy, setBusy] = React.useState<null | "save" | "full" | "incremental">(null);
  React.useEffect(() => {
    if (q.data) setCfg(q.data.config);
  }, [q.data]);

  const sync = async (mode: "full" | "incremental") => {
    setBusy(mode);
    const id = toast.loading(
      mode === "full"
        ? "Carregando chamados do banco do GLPI…"
        : "Buscando chamados novos/alterados…",
    );
    try {
      if (cfg) await save({ data: cfg });
      const r = await run({ data: { mode } });
      toast.success(
        `${plural(r.fetched, "chamado lido", "chamados lidos")}. Total no painel: ${fmtNumber(r.total)}.`,
        { id },
      );
      await qc.invalidateQueries({ queryKey: ["workspace"] });
      await q.refetch();
    } catch (e: any) {
      toast.error(`Falha: ${e?.message ?? e}`, { id });
      await q.refetch();
    } finally {
      setBusy(null);
    }
  };

  const state = q.data?.state;
  const active = dataset.source === "glpi-sql";

  return (
    <Card id="sec-banco">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DatabaseZap className="h-4 w-4 text-brand" /> Indicadores direto do banco do GLPI
          {active ? (
            <Badge variant="success">Em uso</Badge>
          ) : (
            <Badge variant="muted">Inativo</Badge>
          )}
        </CardTitle>
        <CardDescription>
          Usa a conexão SQL acima para alimentar os KPIs e gráficos automáticos com os chamados
          reais — sem CSV. Inclui reaberturas (soluções recusadas no GLPI) e, se desejado, o prazo
          do SLA cadastrado no próprio GLPI.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.error && <Notice variant="danger">{(q.error as Error).message}</Notice>}
        {!cfg ? (
          <Spinner />
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-4">
              <Field label="Histórico na carga completa">
                <Select
                  value={String(cfg.months)}
                  onChange={(v) => setCfg({ ...cfg, months: Number(v) })}
                  options={[
                    { value: "6", label: "Últimos 6 meses" },
                    { value: "12", label: "Últimos 12 meses" },
                    { value: "24", label: "Últimos 24 meses" },
                    { value: "36", label: "Últimos 36 meses" },
                    { value: "60", label: "Últimos 60 meses" },
                    { value: "0", label: "Todo o histórico" },
                  ]}
                />
              </Field>
              <Field
                label="Atualização automática no servidor"
                hint="Funciona mesmo com o painel fechado."
              >
                <Select
                  value={String(cfg.autoMinutes)}
                  onChange={(v) =>
                    setCfg({ ...cfg, autoMinutes: Number(v) as 0 | 5 | 15 | 30 | 60 })
                  }
                  options={[
                    { value: "0", label: "Desligada" },
                    { value: "5", label: "A cada 5 minutos" },
                    { value: "15", label: "A cada 15 minutos" },
                    { value: "30", label: "A cada 30 minutos" },
                    { value: "60", label: "A cada 60 minutos" },
                  ]}
                />
              </Field>
              <Field label="Fuso do banco do GLPI" hint="Brasília: -03:00">
                <Input
                  value={cfg.tzOffset}
                  onChange={(e) => setCfg({ ...cfg, tzOffset: e.target.value.trim() })}
                  className="w-28"
                />
              </Field>
              <Field label="SLA">
                <label className="flex h-9 items-center gap-2 text-sm">
                  <Switch
                    checked={cfg.useGlpiSla}
                    onCheckedChange={(useGlpiSla) => setCfg({ ...cfg, useGlpiSla })}
                  />
                  Usar o prazo do SLA do GLPI
                </label>
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">
              Com o SLA do GLPI ligado, o chamado fica fora do prazo quando passa do “tempo para
              solução” calculado pelo GLPI (que já considera calendário e horário comercial).
              Chamados sem SLA no GLPI continuam usando a regra de 24 horas.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={async () => {
                  setBusy("save");
                  try {
                    await save({ data: cfg });
                    toast.success("Configuração salva.");
                    await q.refetch();
                  } catch (e: any) {
                    toast.error(e?.message);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === "save" ? <Spinner /> : <Save />} Salvar
              </Button>
              <Button disabled={!!busy} onClick={() => sync("full")}>
                {busy === "full" ? <Spinner /> : <DatabaseZap />} Carregar do banco agora
              </Button>
              <Button
                variant="secondary"
                disabled={!!busy || !active}
                onClick={() => sync("incremental")}
              >
                {busy === "incremental" ? <Spinner /> : <RefreshCcw />} Somente novos/alterados
              </Button>
            </div>
            {state?.lastRunAt && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={state.lastStatus === "ok" ? "success" : "danger"}>
                  {state.lastStatus === "ok" ? "OK" : "Erro"}
                </Badge>
                Última sincronização: {fmtDateTime(state.lastRunAt)} — {state.lastMessage}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
