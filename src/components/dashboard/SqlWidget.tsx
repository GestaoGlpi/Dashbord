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
import { Download, ExternalLink, Link2, ListTree, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Input, Textarea } from "@/components/ui/input";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { downloadCsv } from "@/lib/glpi/csv";
import { fetchJsonSource } from "@/lib/glpi/json-source.functions";
import {
  detectTicketColumns,
  maskUrl,
  parseTicketIds,
  toNumber,
  validateJsonUrl,
} from "@/lib/glpi/json-source";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import { runReadOnlySql } from "@/lib/glpi/sql.functions";
import { validateReadOnlySql, SQL_MAX_ROWS } from "@/lib/glpi/sql-guard";
import {
  SQL_CHART_LABELS,
  type JsonWidget,
  type SqlChartType,
  type SqlWidget,
} from "@/lib/glpi/widgets";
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
  emptyMessage = "A consulta não retornou linhas.",
}: {
  result: TabularResult;
  chart: SqlChartType;
  height: number;
  labelColumn?: string;
  valueColumns?: string[];
  /** Base para links de chamados (URL do GLPI). */
  ticketBaseUrl?: string;
  emptyMessage?: string;
}) {
  const { glpiBaseUrl } = useDashboard();
  const baseUrl = glpiBaseUrl || ticketBaseUrl || "";
  const { label, values } = inferColumns(result, labelColumn, valueColumns);
  const ticketCols = React.useMemo(() => detectTicketColumns(result), [result]);
  const truncatedNote = result.truncated ? (
    <div className="mb-1 text-xs text-warning">
      Resultado limitado às primeiras {SQL_MAX_ROWS} linhas de {result.totalRows}.
    </div>
  ) : null;

  if (!result.rows.length) {
    return (
      <ChartBody height={height}>
        <CenterMessage>{emptyMessage}</CenterMessage>
      </ChartBody>
    );
  }

  if (chart === "table" || !label || !values.length) {
    return (
      <ChartBody height={height} className="flex flex-col">
        {truncatedNote}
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
            <thead className="sticky top-0 z-[1] bg-card/95 text-left text-[11px] uppercase tracking-wider text-muted-foreground backdrop-blur">
              <tr>
                {result.columns.map((c) => (
                  <th key={c} className="min-w-20 px-3 py-2 align-bottom font-medium leading-tight">
                    {c.replace(/_/g, " ")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r, i) => (
                <tr
                  key={i}
                  className="border-b border-border/60 transition-colors last:border-0 hover:bg-brand-soft/50"
                >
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
  const prettyName = (v: string) => v.replace(/_/g, " ");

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
      {truncatedNote}
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          {body as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </ChartBody>
  );
}

/** Compatibilidade: nome antigo usado pelo editor SQL. */
export const SqlResultView = TabularResultView;

function LoadingBody({ height, text }: { height: number; text: string }) {
  return (
    <ChartBody height={height}>
      <CenterMessage>
        <Spinner className="mx-auto mb-2" /> {text}
      </CenterMessage>
    </ChartBody>
  );
}

/**
 * Gráfico SQL salvo. Não recebe automaticamente período/equipe/cliente do painel.
 * Números de chamado em colunas reconhecidas viram links para o GLPI.
 */
export function SqlWidgetView({ widget, height }: { widget: SqlWidget; height: number }) {
  const run = useServerFn(runReadOnlySql);
  const q = useQuery({
    queryKey: ["sql", widget.id, widget.sql],
    queryFn: () => run({ data: { sql: widget.sql } }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (q.isLoading) return <LoadingBody height={height} text="Executando consulta…" />;
  if (q.error)
    return (
      <ChartBody height={height}>
        <CenterMessage tone="danger">{(q.error as Error).message}</CenterMessage>
      </ChartBody>
    );
  return (
    <TabularResultView
      result={q.data!}
      chart={widget.chart}
      height={height}
      labelColumn={widget.labelColumn}
      valueColumns={widget.valueColumns}
    />
  );
}

/** Base dos links de chamados de uma fonte JSON: a origem da própria URL (ex.: o GLPI do PowerDash). */
function jsonOrigin(url: string) {
  const v = validateJsonUrl(url);
  return v.ok ? v.url.origin : "";
}

/** Gráfico de fonte JSON externa (ex.: PowerDash), atualizado a cada 5 minutos. */
export function JsonWidgetView({ widget, height }: { widget: JsonWidget; height: number }) {
  const fetchJson = useServerFn(fetchJsonSource);
  const q = useQuery({
    queryKey: ["json", widget.id, widget.url],
    queryFn: () => fetchJson({ data: { url: widget.url } }),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
    retry: 1,
    enabled: !!widget.url,
  });
  if (!widget.url)
    return (
      <ChartBody height={height}>
        <CenterMessage>Informe a URL do JSON nas configurações do gráfico.</CenterMessage>
      </ChartBody>
    );
  if (q.isLoading) return <LoadingBody height={height} text="Buscando dados…" />;
  if (q.error)
    return (
      <ChartBody height={height}>
        <CenterMessage tone="danger">{(q.error as Error).message}</CenterMessage>
      </ChartBody>
    );
  return (
    <TabularResultView
      result={q.data!}
      chart={widget.chart}
      height={height}
      labelColumn={widget.labelColumn}
      valueColumns={widget.valueColumns}
      ticketBaseUrl={jsonOrigin(widget.url)}
      emptyMessage="A fonte não retornou linhas."
    />
  );
}

/** Seletores comuns de visualização e colunas. */
function ChartColumnFields({
  value,
  columns,
  inferred,
  onChange,
}: {
  value: { chart: SqlChartType; labelColumn?: string; valueColumns?: string[] };
  columns: string[];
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
      {columns.length > 0 && value.chart !== "table" && (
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

/** Editor SQL com prévia (prévia de consultas livres restrita ao administrador). */
export function SqlEditor({
  value,
  onChange,
}: {
  value: SqlWidget;
  onChange: (w: SqlWidget) => void;
}) {
  const run = useServerFn(runReadOnlySql);
  const [preview, setPreview] = React.useState<TabularResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const guard = validateReadOnlySql(value.sql);

  const execute = async () => {
    setError(null);
    if (!guard.ok) return setError(guard.error);
    setBusy(true);
    try {
      setPreview(await run({ data: { sql: value.sql } }));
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
        Uma única consulta iniciada por SELECT ou WITH, executada em transação somente leitura, com
        limite de 30 s e até {SQL_MAX_ROWS} linhas retornadas. Período, equipe e cliente do painel{" "}
        <b>não</b> são aplicados automaticamente — inclua-os na SQL se necessário.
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
      <ChartColumnFields
        value={value}
        columns={preview?.columns ?? []}
        inferred={inferColumns(preview ?? undefined, value.labelColumn, value.valueColumns)}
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
        <div className="rounded-xl border bg-background/50 p-3">
          <TabularResultView
            result={preview}
            chart={value.chart}
            height={Math.min(value.height, 420)}
            labelColumn={value.labelColumn}
            valueColumns={value.valueColumns}
          />
        </div>
      )}
    </div>
  );
}

/** Editor de fonte JSON (ex.: PowerDash). */
export function JsonEditor({
  value,
  onChange,
}: {
  value: JsonWidget;
  onChange: (w: JsonWidget) => void;
}) {
  const fetchJson = useServerFn(fetchJsonSource);
  const [preview, setPreview] = React.useState<
    (TabularResult & { name: string | null; comment: string | null }) | null
  >(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const urlCheck = value.url.trim() ? validateJsonUrl(value.url) : null;

  const load = async () => {
    setError(null);
    if (!urlCheck?.ok) return setError(urlCheck ? urlCheck.error : "Informe a URL.");
    setBusy(true);
    try {
      const r = await fetchJson({ data: { url: value.url.trim() } });
      setPreview(r);
      // usa o nome da fonte como título quando o título ainda é o padrão
      if (r.name && ["", "Fonte JSON", "Novo gráfico", "Consulta SQL"].includes(value.title.trim()))
        onChange({ ...value, url: value.url.trim(), title: r.name });
    } catch (e: any) {
      setPreview(null);
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const ticketCols = preview ? detectTicketColumns(preview) : [];

  return (
    <div className="space-y-4">
      <Notice title="Fonte JSON (ex.: PowerDash do GLPI)">
        Cole a URL de um JSON, como{" "}
        <code>…/plugins/powerdash/front/ajax/graphic.json.php?token=…</code>. A busca é feita pelo
        servidor da aplicação e atualizada a cada 5 minutos. Colunas com números de chamado viram
        links para o GLPI. A URL contém o token de acesso: trate-a como senha.
      </Notice>
      <Field label="URL do JSON">
        <div className="flex gap-2">
          <Input
            value={value.url}
            placeholder="https://glpi.suaempresa.com.br/plugins/powerdash/front/ajax/graphic.json.php?token=…"
            onChange={(e) => onChange({ ...value, url: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void load())}
            spellCheck={false}
            autoComplete="off"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={load}
            disabled={busy || !value.url.trim()}
          >
            {busy ? <Spinner /> : <Download />} Carregar
          </Button>
        </div>
      </Field>
      {urlCheck && !urlCheck.ok && <p className="text-xs text-danger">{urlCheck.error}</p>}
      <ChartColumnFields
        value={value}
        columns={preview?.columns ?? []}
        inferred={inferColumns(preview ?? undefined, value.labelColumn, value.valueColumns)}
        onChange={(p) => onChange({ ...value, ...p })}
      />
      {error && (
        <Notice variant="danger" title="Não foi possível carregar">
          {error}
        </Notice>
      )}
      {preview && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {preview.name && <span className="font-medium text-foreground">{preview.name}</span>}
            <span>
              {preview.rows.length} linha(s) · {preview.columns.length} coluna(s) ·{" "}
              {preview.elapsedMs} ms
            </span>
            {ticketCols.length > 0 && (
              <span className="inline-flex items-center gap-1 text-brand">
                <Link2 className="h-3 w-3" /> chamados em: {ticketCols.join(", ")}
              </span>
            )}
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-1 hover:text-foreground"
              onClick={() =>
                downloadCsv(
                  "fonte-json.csv",
                  preview.columns,
                  preview.rows.map((r) => preview.columns.map((c) => r[c])),
                )
              }
            >
              <Download className="h-3 w-3" /> CSV
            </button>
          </div>
          {preview.comment && <p className="text-xs text-muted-foreground">{preview.comment}</p>}
          <div className="rounded-xl border bg-background/50 p-3">
            <TabularResultView
              result={preview}
              chart={value.chart}
              height={Math.min(value.height, 420)}
              labelColumn={value.labelColumn}
              valueColumns={value.valueColumns}
              ticketBaseUrl={jsonOrigin(value.url)}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">Fonte: {maskUrl(value.url)}</p>
        </div>
      )}
    </div>
  );
}
