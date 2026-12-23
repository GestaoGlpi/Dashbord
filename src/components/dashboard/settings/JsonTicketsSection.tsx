import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, FileJson } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useWorkspaceDoc } from "@/hooks/use-workspace";
import { getJsonDatasetFn, saveJsonDatasetFn, syncDatasetFn } from "@/lib/glpi/dataset.functions";
import type { ClientField } from "@/lib/glpi/json-tickets";
import type { JsonSourceEntry } from "@/lib/glpi/json-source";
import { fmtNumber } from "@/lib/glpi/metrics";
import { POWERDASH_TICKETS_SIMPLE_SQL, POWERDASH_TICKETS_SQL } from "@/lib/glpi/powerdash-query";
import { useDashboard } from "../shared";
import { AutoMinutes, LastRun, type AutoMinutesValue } from "./AutoMinutes";

const copy = (sql: string) =>
  navigator.clipboard
    .writeText(sql)
    .then(() => toast.success("Query copiada."))
    .catch(() => toast.error("O navegador não permitiu copiar."));

/** Carrega a lista de chamados de uma fonte JSON (PowerDash) com uma linha por chamado. */
export function JsonTicketsSection() {
  const qc = useQueryClient();
  const { dataset } = useDashboard();
  const get = useServerFn(getJsonDatasetFn);
  const save = useServerFn(saveJsonDatasetFn);
  const sync = useServerFn(syncDatasetFn);
  const lib = useWorkspaceDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const sources = lib.data?.data?.items ?? [];
  const q = useQuery({ queryKey: ["json-dataset"], queryFn: () => get(), retry: false });
  const [cfg, setCfg] = React.useState<{
    sourceId: string | null;
    autoMinutes: AutoMinutesValue;
    clientField?: ClientField;
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (q.data) setCfg((c) => c ?? q.data.config);
  }, [q.data]);
  const known = sources.some((s) => s.id === cfg?.sourceId);

  const change = async (patch: Partial<NonNullable<typeof cfg>>) => {
    if (!cfg) return;
    const next = { ...cfg, ...patch };
    setCfg(next);
    try {
      await save({ data: next });
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    }
  };
  const load = async () => {
    setBusy(true);
    try {
      const r = await sync({ data: { source: "json", mode: "full" } });
      await qc.invalidateQueries({ queryKey: ["workspace"] });
      toast.success(`${fmtNumber(r.total)} chamados carregados.`);
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setBusy(false);
      await q.refetch();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileJson className="h-4 w-4 text-brand" /> Chamados pelo PowerDash
          {dataset.source === "json" && <Badge variant="success">Em uso</Badge>}
        </CardTitle>
        <CardDescription>
          Preenche a Visão geral, as Cobranças, os técnicos e as Consultas sem precisar da API nem
          do banco do GLPI.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.error && <Notice variant="danger">{(q.error as Error).message}</Notice>}
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            Crie um gráfico no PowerDash com a query pronta.{" "}
            <Button
              size="sm"
              variant="outline"
              className="ml-1"
              onClick={() => copy(POWERDASH_TICKETS_SQL)}
            >
              <Copy /> Copiar query
            </Button>
            <span className="mt-1 block text-xs">
              Se o PowerDash recusar, use a{" "}
              <button
                className="underline underline-offset-2 hover:text-foreground"
                onClick={() => copy(POWERDASH_TICKETS_SIMPLE_SQL)}
              >
                versão simples
              </button>
              : ela não traz o tempo em Pendente, as respostas nem as transferências.
            </span>
          </li>
          <li>Cadastre o link JSON dele em “Fontes JSON”, mais abaixo nesta página.</li>
          <li>Escolha a fonte e carregue os chamados.</li>
        </ol>
        {!cfg ? (
          <Spinner />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Fonte com os chamados">
                <Select
                  value={known ? cfg.sourceId! : ""}
                  onChange={(sourceId) => change({ sourceId: sourceId || null })}
                  options={[
                    {
                      value: "",
                      label: sources.length ? "Escolha a fonte" : "Nenhuma fonte cadastrada",
                    },
                    ...sources.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
              </Field>
              <AutoMinutes
                value={cfg.autoMinutes}
                onChange={(autoMinutes) => change({ autoMinutes })}
              />
              <Field
                label="O cliente no GLPI é"
                hint="Vale a partir da próxima carga dos chamados."
              >
                <Select
                  value={cfg.clientField ?? "client"}
                  onChange={(v) => change({ clientField: v as ClientField })}
                  options={[
                    { value: "client", label: "A entidade" },
                    { value: "location", label: "A localização" },
                    { value: "requester", label: "O requerente" },
                  ]}
                />
              </Field>
            </div>
            <Button disabled={!known || busy} onClick={load}>
              {busy ? <Spinner /> : <Download />} Carregar chamados
            </Button>
            <LastRun state={q.data?.state} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
