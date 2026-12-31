import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useWorkspaceDoc } from "@/hooks/use-workspace";
import { numericColumns } from "@/lib/glpi/json-source";
import type { QueryScope, SavedQuery } from "@/lib/glpi/local-sql";
import { READY_QUERIES } from "@/lib/glpi/ready-panels";
import { runLocalQueryFn, runQueryWidgetFn } from "@/lib/glpi/local-query.functions";
import type { QueryWidget } from "@/lib/glpi/widgets";
import { DataIssue } from "../DataIssue";
import { PartialNote, useDashboard } from "../shared";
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
          <ScopeNote scope={q.data!.scope} />
          <TimeNote text={q.data!.timeNote} />
          {q.data!.missing && <MissingDataNote />}
          {q.data!.noPrevious && <NoPreviousNote />}
          <PartialNote text={q.data!.partialNote} />
        </>
      }
      emptyMessage="Nenhum dado para os filtros escolhidos."
    />
  );
}

/** A origem dos chamados não traz o histórico de que esta análise precisa. */
function MissingDataNote() {
  return (
    <DataIssue
      tone="warning"
      className="mb-1.5"
      label="Faltam dados na origem"
      hint="Parte das colunas fica vazia até a origem trazer o histórico dos chamados."
      details="Pela API do GLPI: em Configurações → Dados, clique em Carregar chamados e espere o histórico terminar. Pelo PowerDash: copie a query de novo, troque a do gráfico no PowerDash e carregue os chamados."
    />
  );
}

/** Sem período anterior, as variações e os indicadores (Melhorou/Piorou) ficam vazios. */
export function NoPreviousNote() {
  return (
    <p className="mb-1.5 flex items-start gap-1 text-xs text-warning">
      <CalendarClock className="mt-0.5 h-3 w-3 shrink-0" />
      Sem período anterior para comparar. Escolha um mês mais recente no topo para ver as variações.
    </p>
  );
}

/** Rodapé do gráfico: como os tempos foram contados. */
export function TimeNote({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="order-last mt-4 text-xs text-muted-foreground [p+&]:mt-1">{text}</p>;
}

/** Quais filtros do topo a consulta ignora, se algum. */
export function ScopeNote({ scope }: { scope: QueryScope }) {
  if (scope === "all") return null;
  if (scope === "no-period")
    return (
      // rodapé do gráfico: é contexto, não aviso
      <p className="order-last mt-4 text-xs text-muted-foreground">
        Não depende do período escolhido.
      </p>
    );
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
  const { params } = useDashboard();
  const doc = useWorkspaceDoc<{ items: SavedQuery[] }>("local_queries");
  const items: Pick<SavedQuery, "id" | "name" | "sql">[] = [
    ...(doc.data?.data?.items ?? []),
    ...READY_QUERIES,
  ];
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
              // as análises prontas já trazem o gráfico indicado
              ...READY_QUERIES.find((x) => x.id === queryId)?.view,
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
