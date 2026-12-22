import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Braces,
  Download,
  ExternalLink,
  Filter,
  Link2,
  ListTree,
  Play,
  Plus,
  Variable,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Textarea } from "@/components/ui/input";
import { MultiCheck, Notice, Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { downloadCsv } from "@/lib/glpi/csv";
import { previewJsonFn, runJsonWidgetFn } from "@/lib/glpi/json-source.functions";
import {
  filterTable,
  kpiValue,
  KPI_MODE_LABELS,
  numericColumns,
  type KpiMode,
  detectTicketColumns,
  maskUrl,
  parseTicketIds,
  prettyColumn,
  toNumber,
  validateJsonUrl,
} from "@/lib/glpi/json-source";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import { runReadOnlySql, runWidgetSql } from "@/lib/glpi/sql.functions";
import { usedParams, type DashboardParams } from "@/lib/glpi/sql-params";
import { newId } from "@/lib/glpi/widgets";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import type { JsonSourceEntry } from "@/lib/glpi/json-source";
import { validateReadOnlySql, SQL_MAX_ROWS } from "@/lib/glpi/sql-guard";
import {
  SQL_CHART_LABELS,
  type JsonWidget,
  type SqlChartType,
  type SqlWidget,
} from "@/lib/glpi/widgets";
import { cn } from "@/lib/utils";
import { DataIssue } from "./DataIssue";
import { CenterMessage, CHART_COLORS, ChartBody, tooltipStyle, useDashboard } from "./shared";
import { useTicketDetails } from "./TicketDetails";

/** Resultado tabular comum a SQL e JSON. */
export interface TabularResult {
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  truncated: boolean;
  totalRows: number;
  elapsedMs: number;
}

const isNumeric = (v: unknown) => toNumber(v) != null;

export function inferColumns(
  result: TabularResult | undefined,
  labelColumn?: string,
  valueColumns?: string[],
) {
  if (!result?.rows.length) return { label: labelColumn, values: valueColumns ?? [] };
  const ticketCols = detectTicketColumns(result);
  const numeric = result.columns.filter(
    (c) =>
      !ticketCols.includes(c) &&
      result.rows.some((r) => r[c] != null) &&
      result.rows.every((r) => r[c] == null || isNumeric(r[c])),
  );
  const label =
    labelColumn && result.columns.includes(labelColumn)
      ? labelColumn
      : (result.columns.find((c) => !numeric.includes(c) && !ticketCols.includes(c)) ??
        result.columns[0]);
  const values = valueColumns?.filter((c) => result.columns.includes(c)).length
    ? valueColumns.filter((c) => result.columns.includes(c))
    : numeric.filter((c) => c !== label);
  return { label, values };
}

function formatCell(v: unknown) {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString("pt-BR");
  return String(v);
}

/** Lista de números de chamado como links para o GLPI (+ atalho para o detalhamento). */
function TicketLinks({ ids, baseUrl, raw }: { ids: number[]; baseUrl: string; raw: string }) {
  const { allTickets } = useDashboard();
  const openDetails = useTicketDetails();
  const known = React.useMemo(() => {
    const set = new Set(ids);
    return allTickets.filter((t) => set.has(t.id));
  }, [ids, allTickets]);
  if (!ids.length) return <span className="text-muted-foreground">{raw || "—"}</span>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {ids.map((id) => {
        const url = glpiTicketUrl(baseUrl, id);
        return url ? (
          <a
            key={id}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir chamado no GLPI"
            className="num inline-flex items-center gap-0.5 rounded-md border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-xs text-brand transition hover:bg-brand hover:text-brand-foreground"
          >
            #{id} <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span key={id} className="num rounded-md bg-muted px-1.5 py-0.5 text-xs">
            #{id}
          </span>
        );
      })}
      {known.length > 0 && (
        <button
          onClick={() =>
            openDetails({ title: `Chamados ${ids.map((i) => `#${i}`).join(", ")}`, tickets: known })
          }
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Ver no detalhamento (chamados presentes nos dados carregados)"
        >
          <ListTree className="h-3 w-3" /> ver {known.length}
        </button>
      )}
    </div>
  );
}

export function TabularResultView({
  result,
  chart,
  height,
  labelColumn,
  valueColumns,
  ticketBaseUrl,
  ticketColumns,
  kpiMode = "sum",
  note,
  emptyMessage = "A consulta não retornou linhas.",
}: {
  result: TabularResult;
  chart: SqlChartType;
  height: number;
  labelColumn?: string;
  valueColumns?: string[];
  /** Base para links de chamados (URL do GLPI). */
  ticketBaseUrl?: string;
  /** Colunas com números de chamado (vazio = detecção automática). */
  ticketColumns?: string[];
  kpiMode?: KpiMode;
  /** Aviso exibido acima do conteúdo (ex.: filtros aplicados). */
  note?: React.ReactNode;
  emptyMessage?: string;
}) {
  const { glpiBaseUrl } = useDashboard();
  const baseUrl = glpiBaseUrl || ticketBaseUrl || "";
  const { label, values } = inferColumns(result, labelColumn, valueColumns);
  const ticketCols = React.useMemo(
    () =>
      ticketColumns?.length
        ? ticketColumns.filter((c) => result.columns.includes(c))
        : detectTicketColumns(result),
    [result, ticketColumns],
  );
  const truncatedNote = result.truncated ? (
    <div className="mb-1 text-xs text-warning">
      Resultado limitado às primeiras {SQL_MAX_ROWS} linhas de {result.totalRows}.
    </div>
  ) : null;

  const header = (
    <>
      {note}
      {truncatedNote}
    </>
  );

  if (!result.rows.length) {
    return (
      <ChartBody height={height} className="flex flex-col">
        {header}
        <div className="relative min-h-0 flex-1">
          <CenterMessage>{emptyMessage}</CenterMessage>
        </div>
      </ChartBody>
    );
  }

  if (chart === "kpi") {
    const cols = (values.length ? values : numericColumns(result)).filter(
      (c) => !ticketCols.includes(c),
    );
    const ids = Array.from(
      new Set(result.rows.flatMap((r) => ticketCols.flatMap((c) => parseTicketIds(r[c])))),
    );
    const pct = (c: string) =>
      result.rows.some((r) => typeof r[c] === "string" && String(r[c]).trim().endsWith("%"));
    return (
      <ChartBody height={height} className="flex flex-col">
        {header}
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(170px,1fr))] content-start gap-3 overflow-auto">
          {cols.map((c) => {
            // percentuais não se somam: usa a média
            const mode: KpiMode = kpiMode === "sum" && pct(c) ? "avg" : kpiMode;
            const v = kpiValue(result.rows, c, mode);
            return (
              <div key={c} className="flex flex-col justify-between rounded-lg border p-3">
                <div className="text-[13px] font-medium leading-tight text-muted-foreground first-letter:uppercase">
                  {prettyColumn(c)}
                </div>
                <div className="num mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
                  {v == null
                    ? "—"
                    : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${pct(c) ? "%" : ""}`}
                </div>
                {mode !== kpiMode && (
                  <div className="mt-1 text-[10px] text-muted-foreground">média das linhas</div>
                )}
              </div>
            );
          })}
          {ids.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Chamados ({ids.length}) — clique para abrir no GLPI
              </div>
              <TicketLinks ids={ids.slice(0, 40)} baseUrl={baseUrl} raw="" />
            </div>
          )}
          {!cols.length && !ids.length && (
            <CenterMessage>Nenhuma coluna numérica para exibir como indicador.</CenterMessage>
          )}
        </div>
        <div className="mt-1 text-[10px] text-muted-foreground">{KPI_MODE_LABELS[kpiMode]}</div>
      </ChartBody>
    );
  }

  if (chart === "table" || !label || !values.length) {
    const rightAligned = new Set(
      result.columns.filter((c) => !ticketCols.includes(c) && isNumeric(result.rows[0]?.[c])),
    );
    return (
      <ChartBody height={height} className="flex flex-col">
        {header}
        {chart !== "table" && (
          <div className="mb-1 text-xs text-muted-foreground">
            Sem coluna numérica para o gráfico; exibindo tabela.
          </div>
        )}
        {ticketCols.length > 0 && (
          <div className="mb-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Link2 className="h-3 w-3 text-brand" />
            Números de chamado viram links para o GLPI
            {!baseUrl && " (configure a URL base do GLPI em Configurações)"}.
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto rounded-lg">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] bg-card/95 text-left text-xs text-muted-foreground">
              <tr>
                {result.columns.map((c) => (
                  <th
                    key={c}
                    className={cn(
                      "min-w-20 px-3 py-2 align-bottom font-medium leading-tight first-letter:uppercase",
                      rightAligned.has(c) && "text-right",
                    )}
                  >
                    {prettyColumn(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r, i) => (
                <tr key={i} className="border-b border-border/60 last:border-0 hover:bg-muted/60">
                  {result.columns.map((c) =>
                    ticketCols.includes(c) ? (
                      <td key={c} className="min-w-60 px-3 py-2 align-top">
                        <TicketLinks
                          ids={parseTicketIds(r[c])}
                          baseUrl={baseUrl}
                          raw={formatCell(r[c])}
                        />
                      </td>
                    ) : (
                      <td
                        key={c}
                        className={
                          isNumeric(r[c])
                            ? "num whitespace-nowrap px-3 py-2 text-right align-top"
                            : String(r[c] ?? "").length <= 32
                              ? "whitespace-nowrap px-3 py-2 align-top"
                              : "min-w-48 px-3 py-2 align-top"
                        }
                      >
                        {formatCell(r[c])}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartBody>
    );
  }

  const data = result.rows.map((r) => {
    const o: Record<string, unknown> = { __label: formatCell(r[label]) };
    values.forEach((v) => (o[v] = toNumber(r[v])));
    return o;
  });
  const axis = {
    stroke: "var(--muted-foreground)",
    fontSize: 11,
    tickLine: false,
    axisLine: false,
  } as const;
  const prettyName = prettyColumn;

  let body: React.ReactNode;
  if (chart === "pie") {
    body = (
      <PieChart>
        <Pie
          data={data}
          dataKey={values[0]}
          nameKey="__label"
          innerRadius="50%"
          outerRadius="82%"
          paddingAngle={2}
          cornerRadius={6}
          stroke="var(--card)"
          strokeWidth={2}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
      </PieChart>
    );
  } else if (chart === "line") {
    body = (
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="__label" {...axis} />
        <YAxis {...axis} width={48} />
        <Tooltip contentStyle={tooltipStyle} />
        {values.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} formatter={prettyName} />}
        {values.map((v, i) => (
          <Line
            key={v}
            name={prettyName(v)}
            type="monotone"
            dataKey={v}
            stroke={CHART_COLORS[i % CHART_COLORS.length]}
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
        ))}
      </LineChart>
    );
  } else {
    body = (
      <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="__label" {...axis} />
        <YAxis {...axis} width={48} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)", opacity: 0.6 }} />
        {values.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} formatter={prettyName} />}
        {values.map((v, i) => (
          <Bar
            key={v}
            name={prettyName(v)}
            dataKey={v}
            fill={CHART_COLORS[i % CHART_COLORS.length]}
            radius={[6, 6, 0, 0]}
            maxBarSize={48}
          />
        ))}
      </BarChart>
    );
  }
  return (
    <ChartBody height={height} className="flex flex-col">
      {header}
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          {body as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </ChartBody>
  );
}

function LoadingBody({ height, text }: { height: number; text: string }) {
  return (
    <ChartBody height={height}>
      <CenterMessage>
        <Spinner className="mx-auto mb-2" /> {text}
      </CenterMessage>
    </ChartBody>
  );
}

/** Falha sem dados anteriores: estado compacto, com a mensagem técnica no balão de detalhes. */
function ErrorBody({ height, error }: { height: number; error: unknown }) {
  return (
    <ChartBody height={height}>
      <CenterMessage>
        <DataIssue
          details={errorText(error)}
          hint="A fonte deste gráfico não respondeu como esperado. Uma nova tentativa é feita a cada atualização."
        />
      </CenterMessage>
    </ChartBody>
  );
}

const errorText = (e: unknown) => (e as Error)?.message ?? String(e);

/** A última atualização falhou, mas os dados anteriores continuam na tela. */
function StaleNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <DataIssue
      label="Dados anteriores"
      tone="warning"
      className="mb-1.5"
      details={errorText(error)}
      hint="A última atualização desta fonte falhou; estes são os últimos dados recebidos."
    />
  );
}

/** Somente as variáveis usadas entram na chave de cache (evita reconsultas desnecessárias). */
function pickParams(text: string, params: DashboardParams): Partial<DashboardParams> {
  const out: Partial<DashboardParams> = {};
  for (const n of usedParams(text)) out[n] = params[n];
  // URLs: variáveis podem estar codificadas fora de aspas
  for (const n of ["inicio", "fim", "equipe", "cliente"] as const)
    if (text.includes(`{${n}}`)) out[n] = params[n];
  return out;
}

/**
 * Gráfico SQL salvo. Executado no servidor a partir do gráfico salvo (visualizadores
 * não enviam SQL). Variáveis {inicio}, {fim}, {equipe} e {cliente} recebem os filtros do painel.
 */
export function SqlWidgetView({
  widget,
  panelId,
  height,
}: {
  widget: SqlWidget;
  panelId: string;
  height: number;
}) {
  const { params } = useDashboard();
  const run = useServerFn(runWidgetSql);
  const p = pickParams(widget.sql, params);
  const q = useQuery({
    queryKey: ["sql", panelId, widget.id, widget.sql, p],
    queryFn: () => run({ data: { panelId, widgetId: widget.id, params: p } }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (q.isLoading) return <LoadingBody height={height} text="Executando consulta…" />;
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
      note={<StaleNote error={q.error} />}
    />
  );
}

/** Gráfico de fonte JSON (ex.: PowerDash). A URL e o token ficam no servidor; atualiza com o painel. */
export function JsonWidgetView({
  widget,
  panelId,
  height,
}: {
  widget: JsonWidget;
  panelId: string;
  height: number;
}) {
  const { params } = useDashboard();
  const run = useServerFn(runJsonWidgetFn);
  // as variáveis podem estar nas URLs da biblioteca (invisíveis aqui): envia todas
  const q = useQuery({
    queryKey: [
      "json",
      panelId,
      widget.id,
      widget.sourceIds,
      widget.url,
      widget.valueIndex,
      widget.compare,
      params,
    ],
    queryFn: () => run({ data: { panelId, widgetId: widget.id, params } }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const filtered = useFilteredJson(q.data, widget.applyFilters !== false);
  if (q.isLoading) return <LoadingBody height={height} text="Buscando dados…" />;
  if (q.error && !q.data) return <ErrorBody height={height} error={q.error} />;
  return (
    <TabularResultView
      result={filtered!.result}
      chart={widget.chart}
      height={height}
      labelColumn={widget.labelColumn}
      valueColumns={widget.valueColumns}
      ticketBaseUrl={q.data!.origin ?? undefined}
      ticketColumns={widget.ticketColumns}
      kpiMode={widget.kpiMode}
      note={
        <>
          <StaleNote error={q.error} />
          {filtered!.note}
        </>
      }
      emptyMessage={
        filtered!.filteredOut
          ? "Nenhum dado para os filtros do painel (período/equipe)."
          : "A fonte não retornou linhas."
      }
    />
  );
}

/** Aplica período/equipe/cliente do painel às linhas da fonte JSON e descreve o que foi aplicado. */
function useFilteredJson<
  T extends TabularResult & {
    teamBySource?: boolean;
    preFiltered?: { applied: string[]; ignored: string[] };
  },
>(data: T | undefined | null, enabled: boolean) {
  const { params } = useDashboard();
  return React.useMemo(() => {
    if (!data) return null;
    if (!enabled && !data.preFiltered)
      return { result: data, note: null as React.ReactNode, filteredOut: false };
    // tabela comparativa: já recortada e agrupada no servidor
    const out = data.preFiltered
      ? {
          table: data,
          applied: [...data.preFiltered.applied],
          ignored: [...data.preFiltered.ignored],
        }
      : filterTable(data, {
          start: params.inicio,
          end: params.fim,
          // equipe já aplicada pelo cadastro da fonte (biblioteca)
          team: data.teamBySource ? null : params.equipe,
          client: params.cliente,
        });
    if (!data.preFiltered && data.teamBySource && params.equipe)
      out.applied.push("equipe (cadastro da fonte)");
    // fonte excluída pela equipe: não há colunas para avaliar os demais filtros
    if (data.teamBySource && !data.columns.length) out.ignored.length = 0;
    const note =
      out.applied.length || out.ignored.length ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {out.applied.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <Filter className="h-3 w-3" /> Filtrado por {out.applied.join(", ")}
            </span>
          )}
          {out.ignored.length > 0 && (
            <DataIssue
              tone="warning"
              label={`Filtro não aplicado: ${out.ignored.join(", ")}`}
              hint="As linhas desta fonte não foram recortadas por este filtro."
              details={[
                out.ignored.includes("período") &&
                  "Período: a fonte não tem coluna de data; o período é definido no próprio PowerDash.",
                out.ignored.includes("equipe") &&
                  "Equipe: a fonte não tem coluna de equipe. Defina a equipe dela em Configurações → Fontes JSON.",
                out.ignored.includes("cliente") && "Cliente: a fonte não tem coluna de cliente.",
              ]
                .filter(Boolean)
                .join("\n")}
            />
          )}
        </div>
      ) : null;
    return {
      result: out.table,
      note,
      filteredOut:
        (data.rows.length > 0 && out.table.rows.length === 0) ||
        (!!data.preFiltered && data.rows.length === 0) ||
        (!!data.teamBySource && data.rows.length === 0),
    };
  }, [data, enabled, params]);
}

/** Opções extras: colunas de chamado, modo dos indicadores e filtros do painel (JSON). */
function TabularOptionsFields({
  value,
  result,
  onChange,
  json,
}: {
  value: {
    chart: SqlChartType;
    ticketColumns?: string[];
    kpiMode?: KpiMode;
    applyFilters?: boolean;
  };
  result: TabularResult | null | undefined;
  onChange: (patch: {
    ticketColumns?: string[];
    kpiMode?: KpiMode;
    applyFilters?: boolean;
  }) => void;
  json?: boolean;
}) {
  const auto = result ? detectTicketColumns(result) : [];
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {value.chart === "kpi" && (
        <Field label="Cada indicador mostra">
          <Select
            value={value.kpiMode ?? "sum"}
            onChange={(kpiMode) => onChange({ kpiMode })}
            options={(Object.keys(KPI_MODE_LABELS) as KpiMode[]).map((k) => ({
              value: k,
              label: KPI_MODE_LABELS[k],
            }))}
          />
        </Field>
      )}
      {json && (
        <Field
          label="Filtros do painel"
          hint="Recorta as linhas pelo período, equipe e cliente escolhidos no topo, quando a fonte tem essas colunas."
        >
          <label className="flex h-9 items-center gap-2 text-sm">
            <Switch
              checked={value.applyFilters !== false}
              onCheckedChange={(applyFilters) => onChange({ applyFilters })}
            />
            Aplicar filtros do painel
          </label>
        </Field>
      )}
      {result && result.columns.length > 0 && (
        <Field
          label="Colunas com números de chamado (viram links)"
          hint={
            auto.length
              ? `Detectadas automaticamente: ${auto.join(", ")}`
              : "Nenhuma detectada automaticamente."
          }
          className={value.chart === "kpi" || json ? "" : "md:col-span-2"}
        >
          <MultiCheck
            options={result.columns}
            value={value.ticketColumns ?? []}
            onChange={(ticketColumns) => onChange({ ticketColumns })}
            emptyLabel="Automático"
          />
        </Field>
      )}
    </div>
  );
}

/** Seletores comuns de visualização e colunas. */
function ChartColumnFields({
  value,
  columns,
  numericCols,
  inferred,
  onChange,
}: {
  value: { chart: SqlChartType; labelColumn?: string; valueColumns?: string[] };
  columns: string[];
  /** Colunas numéricas (para o modo indicadores). */
  numericCols?: string[];
  inferred: { label?: string; values: string[] };
  onChange: (patch: {
    chart?: SqlChartType;
    labelColumn?: string;
    valueColumns?: string[];
  }) => void;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Field label="Visualização">
        <Select
          value={value.chart}
          onChange={(chart) => onChange({ chart })}
          options={(Object.keys(SQL_CHART_LABELS) as SqlChartType[]).map((k) => ({
            value: k,
            label: SQL_CHART_LABELS[k],
          }))}
        />
      </Field>
      {columns.length > 0 && value.chart === "kpi" && (
        <Field label="Colunas exibidas como indicadores" className="md:col-span-2">
          <MultiCheck
            options={numericCols ?? columns}
            value={value.valueColumns ?? []}
            onChange={(valueColumns) => onChange({ valueColumns })}
            emptyLabel="Todas as colunas numéricas"
          />
        </Field>
      )}
      {columns.length > 0 && value.chart !== "table" && value.chart !== "kpi" && (
        <>
          <Field label="Coluna de rótulo">
            <Select
              value={inferred.label ?? ""}
              onChange={(labelColumn) => onChange({ labelColumn })}
              options={columns.map((c) => ({ value: c, label: c }))}
            />
          </Field>
          <Field label="Coluna de valor">
            <Select
              value={inferred.values[0] ?? ""}
              onChange={(v) => onChange({ valueColumns: [v] })}
              options={columns.map((c) => ({ value: c, label: c }))}
            />
          </Field>
        </>
      )}
    </div>
  );
}

function VariablesHelp({ kind }: { kind: "sql" | "url" }) {
  const { params } = useDashboard();
  const show = (v: string | null) => (v == null ? "NULL (todos)" : v);
  return (
    <details className="rounded-xl border bg-muted/40 p-3 text-xs">
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
        <Variable className="h-3.5 w-3.5 text-brand" /> Variáveis de filtro do painel
      </summary>
      <div className="mt-2 space-y-2 text-muted-foreground">
        <p>
          {kind === "sql" ? (
            <>
              Use sem aspas; o valor é enviado com segurança ao banco. Ex.:{" "}
              <code>
                WHERE t.date BETWEEN {"{inicio}"} AND {"{fim}"}
              </code>{" "}
              e{" "}
              <code>
                AND ({"{equipe}"} IS NULL OR g.name = {"{equipe}"})
              </code>
              .
            </>
          ) : (
            <>
              Use na URL, se a fonte aceitar filtros. Ex.:{" "}
              <code>
                …&amp;de={"{inicio}"}&amp;ate={"{fim}"}
              </code>{" "}
              (datas AAAA-MM-DD; vazio quando “todos”).
            </>
          )}
        </p>
        <table className="w-full">
          <tbody>
            {(["inicio", "fim", "equipe", "cliente"] as const).map((n) => (
              <tr key={n}>
                <td className="pr-3 font-mono text-foreground">{`{${n}}`}</td>
                <td>valor atual: {show(params[n])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Editor SQL com prévia (prévia de consultas livres restrita ao administrador). */
export function SqlEditor({
  value,
  onChange,
}: {
  value: SqlWidget;
  onChange: (w: SqlWidget) => void;
}) {
  const { params } = useDashboard();
  const run = useServerFn(runReadOnlySql);
  const [preview, setPreview] = React.useState<TabularResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const guard = validateReadOnlySql(value.sql.replace(/\{(inicio|fim|equipe|cliente)\}/g, "?"));

  const execute = async () => {
    setError(null);
    if (!guard.ok) return setError(guard.error);
    setBusy(true);
    try {
      setPreview(await run({ data: { sql: value.sql, params: pickParams(value.sql, params) } }));
    } catch (e: any) {
      setPreview(null);
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Notice title="Consulta SQL direta (somente leitura)">
        Uma única consulta iniciada por SELECT ou WITH, em transação somente leitura, com limite de
        30 s e até {SQL_MAX_ROWS} linhas retornadas. Para acompanhar o período, a equipe e o cliente
        do painel, use as variáveis abaixo.
      </Notice>
      <Field label="SQL">
        <Textarea
          className="min-h-44 font-mono text-xs"
          spellCheck={false}
          value={value.sql}
          onChange={(e) => onChange({ ...value, sql: e.target.value })}
        />
      </Field>
      {!guard.ok && value.sql.trim() && <p className="text-xs text-danger">{guard.error}</p>}
      <VariablesHelp kind="sql" />
      <ChartColumnFields
        value={value}
        columns={preview?.columns ?? []}
        numericCols={preview ? numericColumns(preview) : undefined}
        inferred={inferColumns(preview ?? undefined, value.labelColumn, value.valueColumns)}
        onChange={(p) => onChange({ ...value, ...p })}
      />
      <TabularOptionsFields
        value={value}
        result={preview}
        onChange={(p) => onChange({ ...value, ...p })}
      />
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" onClick={execute} disabled={busy}>
          {busy ? <Spinner /> : <Play />} Executar prévia
        </Button>
        {preview && (
          <span className="text-xs text-muted-foreground">
            {preview.rows.length} linha(s) em {preview.elapsedMs} ms
          </span>
        )}
      </div>
      {error && (
        <Notice variant="danger" title="Erro na consulta">
          {error}
        </Notice>
      )}
      {preview && (
        <div className="rounded-lg border p-3">
          <TabularResultView
            result={preview}
            chart={value.chart}
            height={Math.min(value.height, 420)}
            labelColumn={value.labelColumn}
            valueColumns={value.valueColumns}
            ticketColumns={value.ticketColumns}
            kpiMode={value.kpiMode}
          />
        </div>
      )}
    </div>
  );
}

/** Editor de gráfico JSON: escolhe fontes da biblioteca (uma ou várias, combinadas). */
export function JsonEditor({
  value,
  onChange,
}: {
  value: JsonWidget;
  onChange: (w: JsonWidget) => void;
}) {
  const { params } = useDashboard();
  const preview = useServerFn(previewJsonFn);
  const lib = useWorkspaceDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const saveLib = useSaveDoc<{ items: JsonSourceEntry[] }>("json_sources");
  const sources = lib.data?.data?.items ?? [];
  const [result, setResult] = React.useState<
    | (TabularResult & {
        name: string | null;
        comment: string | null;
        origin: string | null;
        preFiltered?: { applied: string[]; ignored: string[] };
        sourceColumns?: string[];
      })
    | null
  >(null);
  const [rawColumns, setRawColumns] = React.useState<string[]>([]);
  const filteredPreview = useFilteredJson(result, value.applyFilters !== false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newUrl, setNewUrl] = React.useState("");
  const selected = value.sourceIds ?? [];
  const legacy = !selected.length && !!value.url;

  const load = async (ids = selected, compare = value.compare) => {
    setError(null);
    if (!ids.length && !value.url) return setError("Selecione ao menos uma fonte.");
    setBusy(true);
    try {
      const r = await preview({
        data: {
          sourceIds: ids,
          url: ids.length ? undefined : value.url,
          valueIndex: value.valueIndex ?? 0,
          compare: compare ?? null,
          params,
        },
      });
      setResult(r);
      setRawColumns(r.sourceColumns ?? r.columns);
      if (r.name && ["", "Fonte JSON", "Novo gráfico", "Consulta SQL"].includes(value.title.trim()))
        onChange({ ...value, sourceIds: ids, title: r.name });
    } catch (e: any) {
      setResult(null);
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) => {
    const ids = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
    onChange({ ...value, sourceIds: ids, url: "" });
    setResult(null);
  };

  const addSource = async () => {
    const v = validateJsonUrl(newUrl);
    if (!v.ok) return setError(v.error);
    const entry: JsonSourceEntry = {
      id: newId("src"),
      name: newName.trim() || v.url.host,
      url: newUrl.trim(),
    };
    await saveLib.mutateAsync({ items: [...sources, entry] });
    setNewName("");
    setNewUrl("");
    const ids = [...selected, entry.id];
    onChange({ ...value, sourceIds: ids, url: "" });
    void load(ids);
  };

  return (
    <div className="space-y-4">
      <Notice title="Fonte JSON (ex.: PowerDash do GLPI)">
        Escolha uma ou mais fontes da biblioteca. Com várias fontes de mesmo formato (por exemplo,
        um JSON por técnico), o gráfico as combina lado a lado. As URLs e os tokens ficam guardados
        no servidor; visualizadores veem só os dados. Colunas com números de chamado viram links
        para o GLPI.
      </Notice>

      <Field
        label={`Fontes da biblioteca (${selected.length} selecionada${selected.length === 1 ? "" : "s"})`}
      >
        {lib.isLoading ? (
          <Spinner />
        ) : sources.length ? (
          <div className="flex flex-wrap gap-1.5">
            {sources.map((s) => {
              const on = selected.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggle(s.id)}
                  title={maskUrl(s.url)}
                  className={
                    on
                      ? "inline-flex items-center gap-1.5 rounded-full border border-brand bg-brand px-3 py-1 text-xs text-brand-foreground shadow-sm"
                      : "inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs hover:border-brand/50 hover:bg-brand-soft"
                  }
                >
                  <Braces className="h-3 w-3" /> {s.name}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            A biblioteca está vazia. Cadastre a primeira fonte abaixo.
          </p>
        )}
      </Field>
      {legacy && (
        <Notice variant="warning" title="Gráfico com URL avulsa">
          Este gráfico usa uma URL salva diretamente nele. Cadastre-a na biblioteca e selecione-a
          para que o token fique só no servidor.
        </Notice>
      )}

      <details className="rounded-xl border p-3" open={!sources.length}>
        <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-medium">
          <Plus className="h-4 w-4 text-brand" /> Cadastrar nova fonte na biblioteca
        </summary>
        <div className="mt-3 grid gap-2 md:grid-cols-[1fr_2fr_auto]">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome (ex.: Ariene)"
            maxLength={80}
          />
          <Input
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://…/plugins/powerdash/front/ajax/graphic.json.php?token=…"
            spellCheck={false}
            autoComplete="off"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={addSource}
            disabled={!newUrl.trim() || saveLib.isPending}
          >
            <Plus /> Adicionar
          </Button>
        </div>
      </details>

      <ChartColumnFields
        value={value}
        columns={result?.columns ?? []}
        numericCols={result ? numericColumns(result) : undefined}
        inferred={inferColumns(result ?? undefined, value.labelColumn, value.valueColumns)}
        onChange={(p) => onChange({ ...value, ...p })}
      />
      <TabularOptionsFields
        value={value}
        result={result}
        onChange={(p) => onChange({ ...value, ...p })}
        json
      />
      <Field
        label="Tabela comparativa (uma linha por chamado na fonte)"
        hint="Use quando a consulta do PowerDash traz um chamado por linha, com data. O painel agrupa (ex.: equipe e técnico), conta os chamados, calcula as médias (colunas seg_… viram tempo) e compara o período escolhido no topo com o período anterior de mesmo tamanho."
      >
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!value.compare || (value.compare === undefined && !!result?.sourceColumns)}
            onChange={(e) => {
              const compare = e.target.checked ? {} : null;
              onChange({ ...value, compare, chart: e.target.checked ? "table" : value.chart });
              if (selected.length || value.url) void load(selected, compare);
            }}
          />
          Agrupar e comparar com o período anterior
        </label>
        {value.compare && rawColumns.length > 0 && (
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted-foreground">
              Agrupar por (vazio = automático: colunas de texto):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {rawColumns.map((c) => {
                const on = value.compare?.groupBy?.includes(c) ?? false;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      const cur = value.compare?.groupBy ?? [];
                      const groupBy = on ? cur.filter((x) => x !== c) : [...cur, c];
                      const compare = { ...value.compare, groupBy };
                      onChange({ ...value, compare });
                      void load(selected, compare);
                    }}
                    className={
                      on
                        ? "rounded-full border border-brand bg-brand px-2.5 py-0.5 text-xs text-brand-foreground"
                        : "rounded-full border bg-card px-2.5 py-0.5 text-xs hover:border-brand/50"
                    }
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Field>
      {selected.length > 1 && (
        <Field
          label="Ao combinar: coluna numérica de cada fonte"
          hint="Posição da coluna (1 = primeira coluna numérica de cada JSON)."
        >
          <Input
            type="number"
            min={1}
            max={50}
            className="w-28"
            value={(value.valueIndex ?? 0) + 1}
            onChange={(e) =>
              onChange({
                ...value,
                valueIndex: Math.max(0, Math.trunc(Number(e.target.value) || 1) - 1),
              })
            }
          />
        </Field>
      )}
      <VariablesHelp kind="url" />
      <Button
        type="button"
        variant="secondary"
        onClick={() => load()}
        disabled={busy || (!selected.length && !value.url)}
      >
        {busy ? <Spinner /> : <Download />} Carregar prévia
      </Button>

      {error && (
        <Notice variant="danger" title="Não foi possível carregar">
          {error}
        </Notice>
      )}
      {result && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {result.name && <span className="font-medium text-foreground">{result.name}</span>}
            <span>
              {result.rows.length} linha(s) · {result.columns.length} coluna(s) · {result.elapsedMs}{" "}
              ms
            </span>
            {detectTicketColumns(result).length > 0 && (
              <span className="inline-flex items-center gap-1 text-brand">
                <Link2 className="h-3 w-3" /> chamados em: {detectTicketColumns(result).join(", ")}
              </span>
            )}
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-1 hover:text-foreground"
              onClick={() =>
                downloadCsv(
                  "fonte-json.csv",
                  result.columns,
                  result.rows.map((r) => result.columns.map((c) => r[c])),
                )
              }
            >
              <Download className="h-3 w-3" /> CSV
            </button>
          </div>
          {result.comment && <p className="text-xs text-muted-foreground">{result.comment}</p>}
          <div className="rounded-lg border p-3">
            <TabularResultView
              result={filteredPreview?.result ?? result}
              chart={value.chart}
              height={Math.min(value.height, 420)}
              labelColumn={value.labelColumn}
              valueColumns={value.valueColumns}
              ticketBaseUrl={result.origin ?? undefined}
              ticketColumns={value.ticketColumns}
              kpiMode={value.kpiMode}
              note={filteredPreview?.note}
            />
          </div>
        </div>
      )}
    </div>
  );
}
