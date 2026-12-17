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
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Textarea } from "@/components/ui/input";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { runReadOnlySql, type SqlResult } from "@/lib/glpi/sql.functions";
import { validateReadOnlySql, SQL_MAX_ROWS } from "@/lib/glpi/sql-guard";
import { SQL_CHART_LABELS, type SqlChartType, type SqlWidget } from "@/lib/glpi/widgets";
import { CenterMessage, CHART_COLORS, ChartBody, tooltipStyle } from "./shared";

const isNumeric = (v: unknown) =>
  typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)));

export function inferColumns(
  result: SqlResult | undefined,
  labelColumn?: string,
  valueColumns?: string[],
) {
  if (!result?.rows.length) return { label: labelColumn, values: valueColumns ?? [] };
  const numeric = result.columns.filter((c) =>
    result.rows.every((r) => r[c] == null || isNumeric(r[c])),
  );
  const label =
    labelColumn && result.columns.includes(labelColumn)
      ? labelColumn
      : (result.columns.find((c) => !numeric.includes(c)) ?? result.columns[0]);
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

export function SqlResultView({
  result,
  chart,
  height,
  labelColumn,
  valueColumns,
}: {
  result: SqlResult;
  chart: SqlChartType;
  height: number;
  labelColumn?: string;
  valueColumns?: string[];
}) {
  const { label, values } = inferColumns(result, labelColumn, valueColumns);
  const truncatedNote = result.truncated ? (
    <div className="mb-1 text-xs text-warning">
      Resultado limitado às primeiras {SQL_MAX_ROWS} linhas de {result.totalRows}.
    </div>
  ) : null;

  if (!result.rows.length) {
    return (
      <ChartBody height={height}>
        <CenterMessage>A consulta não retornou linhas.</CenterMessage>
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
        <div className="min-h-0 flex-1 overflow-auto">
          <Table>
            <THead>
              <tr>
                {result.columns.map((c) => (
                  <TH key={c}>{c}</TH>
                ))}
              </tr>
            </THead>
            <TBody>
              {result.rows.map((r, i) => (
                <TR key={i}>
                  {result.columns.map((c) => (
                    <TD key={c} className={isNumeric(r[c]) ? "num text-right" : ""}>
                      {formatCell(r[c])}
                    </TD>
                  ))}
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </ChartBody>
    );
  }

  const data = result.rows.map((r) => {
    const o: Record<string, unknown> = { __label: formatCell(r[label]) };
    values.forEach((v) => (o[v] = r[v] == null ? null : Number(r[v])));
    return o;
  });
  const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false } as const;

  let body: React.ReactNode;
  if (chart === "pie") {
    body = (
      <PieChart>
        <Pie data={data} dataKey={values[0]} nameKey="__label" innerRadius="45%" outerRadius="80%">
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
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="__label" {...axis} />
        <YAxis {...axis} width={48} />
        <Tooltip contentStyle={tooltipStyle} />
        {values.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {values.map((v, i) => (
          <Line
            key={v}
            type="monotone"
            dataKey={v}
            stroke={CHART_COLORS[i % CHART_COLORS.length]}
            strokeWidth={2}
            dot={false}
          />
        ))}
      </LineChart>
    );
  } else {
    body = (
      <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
        <XAxis dataKey="__label" {...axis} />
        <YAxis {...axis} width={48} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} />
        {values.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
        {values.map((v, i) => (
          <Bar
            key={v}
            dataKey={v}
            fill={CHART_COLORS[i % CHART_COLORS.length]}
            radius={[4, 4, 0, 0]}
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

/**
 * Gráfico SQL salvo. Não recebe automaticamente período/equipe/cliente do painel.
 * Não possui detalhamento por chamado (resultado agregado).
 */
export function SqlWidgetView({ widget, height }: { widget: SqlWidget; height: number }) {
  const run = useServerFn(runReadOnlySql);
  const q = useQuery({
    queryKey: ["sql", widget.id, widget.sql],
    queryFn: () => run({ data: { sql: widget.sql } }),
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (q.isLoading)
    return (
      <ChartBody height={height}>
        <CenterMessage>
          <Spinner className="mx-auto mb-2" /> Executando consulta…
        </CenterMessage>
      </ChartBody>
    );
  if (q.error)
    return (
      <ChartBody height={height}>
        <CenterMessage tone="danger">{(q.error as Error).message}</CenterMessage>
      </ChartBody>
    );
  return (
    <SqlResultView
      result={q.data!}
      chart={widget.chart}
      height={height}
      labelColumn={widget.labelColumn}
      valueColumns={widget.valueColumns}
    />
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
  const [preview, setPreview] = React.useState<SqlResult | null>(null);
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

  const columns = preview?.columns ?? [];
  const inferred = inferColumns(preview ?? undefined, value.labelColumn, value.valueColumns);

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
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Visualização">
          <Select
            value={value.chart}
            onChange={(chart) => onChange({ ...value, chart })}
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
                onChange={(labelColumn) => onChange({ ...value, labelColumn })}
                options={columns.map((c) => ({ value: c, label: c }))}
              />
            </Field>
            <Field label="Coluna de valor">
              <Select
                value={inferred.values[0] ?? ""}
                onChange={(v) => onChange({ ...value, valueColumns: [v] })}
                options={columns.map((c) => ({ value: c, label: c }))}
              />
            </Field>
          </>
        )}
      </div>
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
        <div className="rounded-lg border p-2">
          <SqlResultView
            result={preview}
            chart={value.chart}
            height={value.height}
            labelColumn={value.labelColumn}
            valueColumns={value.valueColumns}
          />
        </div>
      )}
    </div>
  );
}
