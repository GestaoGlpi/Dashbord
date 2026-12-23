import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useWorkspaceDoc } from "@/hooks/use-workspace";
import { numericColumns } from "@/lib/glpi/json-source";
import type { SavedQuery } from "@/lib/glpi/local-sql";
import { runLocalQueryFn, runQueryWidgetFn } from "@/lib/glpi/local-query.functions";
import type { QueryWidget } from "@/lib/glpi/widgets";
import { DataIssue } from "../DataIssue";
import { useDashboard } from "../shared";
import {
  ChartColumnFields,
  ErrorBody,
  inferColumns,
  LoadingBody,
  StaleNote,
  TabularOptionsFields,
  TabularResultView,
} from "../SqlWidget";

/** Gráfico de uma consulta salva na Central. Sempre acompanha a versão atual da consulta. */
export function QueryWidgetView({
  widget,
  panelId,
  height,
}: {
  widget: QueryWidget;
  panelId: string;
  height: number;
}) {
  const { params } = useDashboard();
  const run = useServerFn(runQueryWidgetFn);
  const q = useQuery({
    queryKey: ["query", panelId, widget.id, widget.queryId, params],
    queryFn: () => run({ data: { panelId, widgetId: widget.id, params } }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (q.isLoading) return <LoadingBody height={height} text="Consultando…" />;
  if (q.error && !q.data) return <ErrorBody height={height} error={q.error} />;
  return (
    <TabularResultView
      result={q.data!}
      chart={widget.chart}
      height={height}
      labelColumn={widget.labelColumn}
      valueColumns={widget.valueColumns}
      ticketColumns={widget.ticketColumns}
      kpiMode={widget.kpiMode}
      note={
        <>
          <StaleNote error={q.error} />
          {!q.data!.usesFilters && <NoFiltersNote />}
        </>
      }
      emptyMessage="Nenhum dado para os filtros escolhidos."
    />
  );
}

/** A consulta lê todos os chamados, sem os filtros do topo. */
export function NoFiltersNote() {
  return (
    <DataIssue
      tone="warning"
      className="mb-1.5"
      label="Não segue os filtros do topo"
      hint="Esta consulta mostra sempre todos os chamados."
      details="Para acompanhar o período, a equipe e os demais filtros, use a tabela chamados_filtrados no lugar de chamados."
    />
  );
}

export function QueryWidgetEditor({
  value,
  onChange,
}: {
  value: QueryWidget;
  onChange: (w: QueryWidget) => void;
}) {
  const { params, goTo } = useDashboard();
  const doc = useWorkspaceDoc<{ items: SavedQuery[] }>("local_queries");
  const items = doc.data?.data?.items ?? [];
  const saved = items.find((q) => q.id === value.queryId);
  const run = useServerFn(runLocalQueryFn);
  const q = useQuery({
    queryKey: ["query", "preview", saved?.sql, params],
    queryFn: () => run({ data: { sql: saved!.sql, params } }),
    enabled: !!saved,
    retry: false,
  });
  const result = q.data;
  if (doc.isLoading) return <Spinner />;
  if (!items.length)
    return (
      <Notice title="Nenhuma consulta salva">
        <div className="space-y-3">
          <p>
            Crie a primeira em Consultas, a partir de um modelo pronto. Depois ela aparece aqui.
          </p>
          <Button size="sm" onClick={() => goTo("queries")}>
            Abrir Consultas
          </Button>
        </div>
      </Notice>
    );
  return (
    <div className="space-y-4">
      <Field label="Consulta">
        <Select
          value={saved ? value.queryId : ""}
          onChange={(queryId) => {
            const next = items.find((x) => x.id === queryId);
            const auto =
              ["", "Novo gráfico", "Consulta"].includes(value.title.trim()) ||
              value.title === saved?.name;
            onChange({
              ...value,
              queryId,
              title: auto && next ? next.name : value.title,
              labelColumn: undefined,
              valueColumns: undefined,
              ticketColumns: undefined,
            });
          }}
          options={[
            { value: "", label: "Escolha uma consulta" },
            ...items.map((x) => ({ value: x.id, label: x.name })),
          ]}
        />
      </Field>
      {saved && (
        <>
          <ChartColumnFields
            value={value}
            columns={result?.columns ?? []}
            numericCols={result ? numericColumns(result) : undefined}
            inferred={inferColumns(result, value.labelColumn, value.valueColumns)}
            onChange={(p) => onChange({ ...value, ...p })}
          />
          <TabularOptionsFields
            value={value}
            result={result}
            onChange={(p) => onChange({ ...value, ...p })}
          />
          {q.isLoading && <LoadingBody height={160} text="Consultando…" />}
          {q.error && (
            <Notice variant="danger" title="Erro na consulta">
              {(q.error as Error).message}
            </Notice>
          )}
          {result && (
            <div className="rounded-lg border p-3">
              <TabularResultView
                result={result}
                chart={value.chart}
                height={Math.min(value.height, 420)}
                labelColumn={value.labelColumn}
                valueColumns={value.valueColumns}
                ticketColumns={value.ticketColumns}
                kpiMode={value.kpiMode}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
