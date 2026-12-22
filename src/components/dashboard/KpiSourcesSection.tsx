import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LayoutGrid, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import {
  AUTO_PREVIOUS,
  COUNT_ROWS,
  numericColumns,
  periodColumnOf,
  SUMMARY_KPI_KEYS,
  SUMMARY_KPI_LABELS,
  type JsonSourceEntry,
  type KpiSourceItem,
  type SummaryKpiKey,
} from "@/lib/glpi/json-source";
import { previewJsonFn } from "@/lib/glpi/json-source.functions";

const NONE = "__none__";

/** Escolhe, para cada quadrado do resumo, uma fonte JSON e as colunas de valor e período anterior. */
export function KpiSourcesSection() {
  const qc = useQueryClient();
  const lib = useWorkspaceDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const doc = useWorkspaceDoc<{ items: KpiSourceItem[] }>("kpi_sources");
  const save = useSaveDoc<{ items: KpiSourceItem[] }>("kpi_sources");
  const preview = useServerFn(previewJsonFn);
  const sources = lib.data?.data?.items ?? [];
  const [items, setItems] = React.useState<KpiSourceItem[]>([]);
  const [columns, setColumns] = React.useState<
    Record<string, { numeric: string[]; period: string | null }>
  >({});
  const [loading, setLoading] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (doc.data !== undefined) setItems(doc.data?.data?.items ?? []);
  }, [doc.data]);

  const loadColumns = React.useCallback(
    async (sourceId: string, silent = false) => {
      if (columns[sourceId]) return columns[sourceId];
      setLoading(sourceId);
      try {
        const r = await preview({ data: { sourceIds: [sourceId] } });
        const info = { numeric: numericColumns(r), period: periodColumnOf(r) };
        setColumns((c) => ({ ...c, [sourceId]: info }));
        return info;
      } catch (e: any) {
        // ao abrir a tela não avisa: a falha já aparece no quadrado e em "Testar" (Fontes JSON)
        if (!silent) toast.error(e?.message ?? String(e));
        return { numeric: [] as string[], period: null as string | null };
      } finally {
        setLoading(null);
      }
    },
    [columns, preview],
  );

  // carrega as colunas das fontes já configuradas
  React.useEffect(() => {
    for (const it of items) if (!columns[it.sourceId]) void loadColumns(it.sourceId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.sourceId).join(",")]);

  const get = (key: SummaryKpiKey) => items.find((i) => i.key === key);
  const set = (key: SummaryKpiKey, patch: Partial<KpiSourceItem> | null) =>
    setItems((cur) => {
      if (!patch) return cur.filter((i) => i.key !== key);
      const ex = cur.find((i) => i.key === key);
      return ex
        ? cur.map((i) => (i.key === key ? { ...i, ...patch } : i))
        : [...cur, { key, sourceId: "", valueColumn: "", ...patch } as KpiSourceItem];
    });

  const chooseSource = async (key: SummaryKpiKey, sourceId: string) => {
    if (sourceId === NONE) return set(key, null);
    const info = await loadColumns(sourceId);
    const cols = info.numeric;
    // lista de chamados com data (ex.: chamado_id + data): conta as linhas do período escolhido
    const onlyIds = cols.every((c) => /(^id$|_id$|chamado|ticket)/i.test(c));
    if (info.period && onlyIds) {
      set(key, { sourceId, valueColumn: COUNT_ROWS, previousColumn: AUTO_PREVIOUS });
      return;
    }
    // totais prontos: primeira coluna numérica como valor e uma "anterior" como período anterior
    const prev = cols.find((c) => /anterior|previous|prev/i.test(c)) ?? null;
    const value = cols.find((c) => c !== prev) ?? "";
    set(key, { sourceId, valueColumn: value, previousColumn: prev });
  };

  const submit = async () => {
    const valid = items.filter((i) => i.sourceId && i.valueColumn);
    try {
      await save.mutateAsync({ items: valid });
      await qc.invalidateQueries({ queryKey: ["json", "kpi-sources"] });
      toast.success("Quadrados do resumo salvos.");
    } catch (e: any) {
      toast.error(e?.message);
    }
  };

  return (
    <Card id="sec-quadros">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LayoutGrid className="h-4 w-4 text-brand" /> Quadrados do resumo (fontes JSON)
        </CardTitle>
        <CardDescription>
          Escolha uma fonte da biblioteca para substituir o número de um quadrado do topo (ex.:
          “Chamados” vindo do PowerDash). Quadrados sem fonte continuam usando os chamados
          carregados. A variação usa a coluna do período anterior, se houver.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {lib.isLoading || doc.isLoading ? (
          <Spinner />
        ) : !sources.length ? (
          <p className="text-sm text-muted-foreground">
            Cadastre antes uma fonte em “Fontes JSON (PowerDash)”.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Quadrado</th>
                    <th className="px-3 py-2 font-medium">Fonte</th>
                    <th className="px-3 py-2 font-medium">Coluna do valor</th>
                    <th className="px-3 py-2 font-medium">Período anterior (variação)</th>
                  </tr>
                </thead>
                <tbody>
                  {SUMMARY_KPI_KEYS.map((key) => {
                    const it = get(key);
                    const info = it ? columns[it.sourceId] : undefined;
                    const cols = info?.numeric ?? [];
                    return (
                      <tr key={key} className="border-t">
                        <td className="whitespace-nowrap px-3 py-2 font-medium">
                          {SUMMARY_KPI_LABELS[key]}
                        </td>
                        <td className="min-w-48 px-3 py-2">
                          <Select
                            value={it?.sourceId || NONE}
                            onChange={(v) => void chooseSource(key, v)}
                            options={[
                              { value: NONE, label: "— chamados carregados —" },
                              ...sources.map((s) => ({ value: s.id, label: s.name })),
                            ]}
                          />
                        </td>
                        <td className="min-w-48 px-3 py-2">
                          {it ? (
                            loading === it.sourceId ? (
                              <Spinner />
                            ) : (
                              <Select
                                value={it.valueColumn || ""}
                                onChange={(valueColumn) => set(key, { valueColumn })}
                                options={[
                                  { value: "", label: "Escolha…" },
                                  {
                                    value: COUNT_ROWS,
                                    label: "Contar linhas (cada linha = 1 chamado)",
                                  },
                                  ...cols.map((c) => ({ value: c, label: c })),
                                ]}
                              />
                            )
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="min-w-48 px-3 py-2">
                          {it && loading !== it.sourceId ? (
                            <Select
                              value={it.previousColumn || NONE}
                              onChange={(v) => set(key, { previousColumn: v === NONE ? null : v })}
                              options={[
                                { value: NONE, label: "Sem variação" },
                                ...(info?.period
                                  ? [
                                      {
                                        value: AUTO_PREVIOUS,
                                        label: `Período anterior automático (coluna “${info.period}”)`,
                                      },
                                    ]
                                  : []),
                                ...cols.map((c) => ({ value: c, label: c })),
                              ]}
                            />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Button onClick={submit} disabled={save.isPending}>
              {save.isPending ? <Spinner /> : <Save />} Salvar quadrados
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
