import * as React from "react";
import { BellRing, Save, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Segmented, Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { usePriorityClientsConfig } from "@/hooks/use-priority-clients";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import type { AlertRule } from "@/lib/glpi/alerts";
import { fmtNumber } from "@/lib/glpi/metrics";
import {
  canRank,
  clientRanking,
  PRIORITY_CLIENTS_MAX,
  RANKING_DAYS,
  sameClient,
  type PriorityClientsConfig,
} from "@/lib/glpi/priority-clients";
import { useDashboard } from "../shared";
import { plural } from "@/lib/utils";

/** Configurações → Avisos → Clientes prioritários. */
export function PriorityClientsSection({ onCreateAlert }: { onCreateAlert: () => void }) {
  const { allTickets, options } = useDashboard();
  const current = usePriorityClientsConfig();
  const save = useSaveDoc<PriorityClientsConfig>("priority_clients");
  const alerts = useWorkspaceDoc<{ items: AlertRule[] }>("alert_rules");
  const [cfg, setCfg] = React.useState(current);
  React.useEffect(() => setCfg(current), [current]);
  const ranking = React.useMemo(
    () => clientRanking(allTickets, undefined, cfg.ignore),
    [allTickets, cfg.ignore],
  );
  const top = ranking.slice(0, PRIORITY_CLIENTS_MAX);
  const slots = Array.from({ length: PRIORITY_CLIENTS_MAX }, (_, i) => cfg.clients[i] ?? "");
  const known = (name: string) => options.clients.some((c) => sameClient(c, name));
  const alertOn = (alerts.data?.data?.items ?? []).some(
    (r) => r.active && r.kind === "priority_client",
  );

  const setMode = (mode: PriorityClientsConfig["mode"]) =>
    setCfg({
      ...cfg,
      mode,
      // parte dos 5 com mais chamados, para só trocar os que precisar
      clients:
        mode === "manual" && !cfg.clients.some(Boolean) ? top.map((r) => r.name) : cfg.clients,
    });

  const submit = async () => {
    const clients = cfg.clients
      .map((c) => c.trim())
      .filter((c, i, all) => c && all.findIndex((x) => sameClient(x, c)) === i);
    if (cfg.active && cfg.mode === "manual" && !clients.length)
      return toast.error("Escolha ao menos um cliente.");
    if (!(cfg.resolveHours > 0)) return toast.error("O prazo deve ser maior que zero.");
    try {
      await save.mutateAsync({ ...cfg, clients });
      toast.success("Clientes prioritários salvos.");
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Star className="h-4 w-4 text-brand" /> Clientes prioritários
        </CardTitle>
        <CardDescription>
          Chamado aberto por um destes clientes já entra como urgente, no topo da Visão geral e das
          Cobranças. O SLA e os indicadores não mudam.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={cfg.active}
            onCheckedChange={(active) => setCfg({ ...cfg, active })}
            aria-label="Tratar chamados destes clientes como urgentes"
          />
          Tratar chamados destes clientes como urgentes
        </label>
        {cfg.active && (
          <>
            <Segmented
              value={cfg.mode}
              onChange={setMode}
              options={[
                { value: "auto", label: "Os 5 com mais chamados" },
                { value: "manual", label: "Escolher os clientes" },
              ]}
            />
            {cfg.mode === "auto" ? (
              canRank(ranking) ? (
                <div>
                  <ol className="divide-y rounded-lg border text-sm">
                    {top.map((r, i) => (
                      <li key={r.name} className="flex gap-3 px-3 py-2">
                        <span className="num w-4 text-muted-foreground">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{r.name}</span>
                        <span className="num text-muted-foreground">
                          {fmtNumber(r.count)} chamados
                        </span>
                        <button
                          type="button"
                          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                          aria-label={`Tirar ${r.name} dos prioritários`}
                          onClick={() => setCfg({ ...cfg, ignore: [...cfg.ignore, r.name] })}
                        >
                          Tirar
                        </button>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Chamados abertos nos últimos {RANKING_DAYS} dias. A lista se atualiza sozinha.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border border-warning/40 bg-warning-soft/40 px-3 py-2 text-sm">
                  {ranking.length
                    ? `Só há ${plural(ranking.length, "cliente")} nos chamados dos últimos ${RANKING_DAYS} dias, então todos seriam urgentes. Confira em Dados qual campo do GLPI é o cliente, ou escolha os clientes.`
                    : `Nenhum chamado com cliente nos últimos ${RANKING_DAYS} dias. Carregue os chamados ou escolha os clientes.`}
                </p>
              )
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <datalist id="priority-client-options">
                  {options.clients.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                {slots.map((value, i) => (
                  <Field
                    key={i}
                    label={`Cliente ${i + 1}`}
                    hint={
                      value.trim() && options.clients.length && !known(value)
                        ? "Não aparece nos chamados carregados"
                        : undefined
                    }
                  >
                    <Input
                      list="priority-client-options"
                      value={value}
                      maxLength={200}
                      placeholder="Digite para buscar"
                      onChange={(e) =>
                        setCfg({
                          ...cfg,
                          clients: slots.map((s, j) => (j === i ? e.target.value : s)),
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
            )}
            {cfg.mode === "auto" && cfg.ignore.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                Nunca entram na lista:
                {cfg.ignore.map((name) => (
                  <span key={name} className="inline-flex items-center gap-1.5 text-foreground">
                    {name}
                    <button
                      type="button"
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                      aria-label={`Voltar a considerar ${name}`}
                      onClick={() =>
                        setCfg({ ...cfg, ignore: cfg.ignore.filter((x) => x !== name) })
                      }
                    >
                      Voltar
                    </button>
                  </span>
                ))}
              </p>
            )}
            <Field
              label="Resolver em até (horas)"
              hint="Horas corridas desde a abertura."
              className="max-w-56"
            >
              <Input
                type="number"
                min={0.5}
                step="any"
                value={String(cfg.resolveHours)}
                onChange={(e) =>
                  setCfg({ ...cfg, resolveHours: Math.max(0, Number(e.target.value) || 0) })
                }
              />
            </Field>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending ? <Spinner /> : <Save />} Salvar clientes
          </Button>
          {cfg.active &&
            (alertOn ? (
              <span className="text-xs text-muted-foreground">
                Aviso no Teams, Slack ou e-mail ligado.
              </span>
            ) : (
              <Button variant="outline" onClick={onCreateAlert}>
                <BellRing /> Avisar no Teams ou e-mail
              </Button>
            ))}
        </div>
      </CardContent>
    </Card>
  );
}
