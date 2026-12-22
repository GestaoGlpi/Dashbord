import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Label,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, MousePointerClick } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Skeleton } from "@/components/ui/misc";
import {
  aggregate,
  formatMetric,
  GROUP_BY_LABELS,
  METRICS,
  ticketsForMetric,
  type AggregateRow,
  type MetricWidget,
} from "@/lib/glpi/widgets";
import type { Ticket } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";
import { useChartActions } from "./ChartActions";
import { CenterMessage, CHART_COLORS, ChartBody, useDashboard } from "./shared";
import { SortableTH } from "@/components/ui/sortable";
import { sortRows, type SortState } from "@/lib/glpi/table-view";
import { DataIssue } from "./DataIssue";

const axisProps = {
  stroke: "var(--muted-foreground)",
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const;

function ChartTooltip({ active, payload, label, fmt, metricLabel }: any) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  const name = p.payload?.label ?? label;
  return (
    <div className="rounded-xl border bg-card px-3 py-2 text-xs shadow-hover animate-scale-in">
      <div className="mb-1 font-medium text-foreground">{name}</div>
      <div className="flex items-center gap-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: p.color ?? p.payload?.fill ?? "var(--brand)" }}
        />
        <span className="text-muted-foreground">{metricLabel}:</span>
        <span className="num font-semibold text-foreground">{fmt(Number(p.value))}</span>
      </div>
      {p.payload?.count != null && (
        <div className="mt-0.5 text-muted-foreground">{p.payload.count} chamado(s)</div>
      )}
      <div className="mt-1 flex items-center gap-1 text-[10px] text-brand">
        <MousePointerClick className="h-3 w-3" /> clique para ações
      </div>
    </div>
  );
}

export function ChartSkeleton({ height }: { height: number }) {
  return (
    <ChartBody height={height} className="flex items-end gap-3 px-2 pb-6">
      {[60, 85, 45, 70, 95, 55].map((h, i) => (
        <Skeleton key={i} className="flex-1" style={{ height: `${h}%` }} />
      ))}
    </ChartBody>
  );
}

export function MetricWidgetView({
  widget,
  tickets: ticketsOverride,
  height,
}: {
  widget: Pick<MetricWidget, "title" | "chart" | "metric" | "groupBy" | "limit" | "filters">;
  tickets?: Ticket[];
  height: number;
}) {
  const ctx = useDashboard();
  const actions = useChartActions();
  const tickets = ticketsOverride ?? ctx.tickets;
  const { referenceDate } = ctx;
  const gid = React.useId().replace(/:/g, "");
  const [active, setActive] = React.useState<number | null>(null);
  const [sort, setSort] = React.useState<SortState | null>(null);

  const result = React.useMemo(() => {
    try {
      return { ok: true as const, data: aggregate(tickets, widget, referenceDate) };
    } catch (e: any) {
      return { ok: false as const, error: e?.message ?? "Erro ao calcular" };
    }
  }, [tickets, widget, referenceDate]);

  if (!result.ok) {
    return (
      <ChartBody height={height}>
        <CenterMessage>
          <DataIssue
            details={result.error}
            hint="Não foi possível calcular este gráfico. Revise os filtros dele no editor."
          />
        </CenterMessage>
      </ChartBody>
    );
  }

  const { rows, warning, total } = result.data;
  const meta = METRICS[widget.metric];
  const fmt = (v: number) => formatMetric(v, widget.metric);
  const act = (row: AggregateRow) =>
    actions({
      title: `${widget.title} — ${row.label}`,
      description: `${meta.label}: ${fmt(row.value)}`,
      label: row.label,
      key: row.key,
      groupBy: widget.groupBy,
      tickets: ticketsForMetric(row.tickets, widget.metric, referenceDate),
    });
  const onItemClick = (data: any) => {
    const key = data?.key ?? data?.payload?.key;
    const row = rows.find((r) => r.key === key);
    if (row) act(row);
  };
  const data = rows.map((r) => ({
    key: r.key,
    label: r.label,
    value: Number(r.value.toFixed(2)),
    count: r.tickets.length,
  }));
  const tooltip = (
    <Tooltip
      content={<ChartTooltip fmt={fmt} metricLabel={meta.label} />}
      cursor={{ fill: "var(--muted)", opacity: 0.6, radius: 8 } as any}
    />
  );
  const dim = (i: number) => (active == null || active === i ? 1 : 0.35);

  const warn = warning ? (
    <div className="mb-2 flex items-start gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {warning}
    </div>
  ) : null;

  if (!total) {
    return (
      <ChartBody height={height}>
        <CenterMessage>Sem chamados para os filtros e o período selecionados.</CenterMessage>
      </ChartBody>
    );
  }

  const gradients = (
    <defs>
      <linearGradient id={`${gid}-v`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={1} />
        <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={1} />
      </linearGradient>
      <linearGradient id={`${gid}-h`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={1} />
        <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={1} />
      </linearGradient>
      <linearGradient id={`${gid}-a`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.35} />
        <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
      </linearGradient>
    </defs>
  );

  let body: React.ReactNode;
  switch (widget.chart) {
    case "kpi": {
      const all = aggregate(tickets, { ...widget, groupBy: "none", limit: 0 }, referenceDate)
        .rows[0];
      body = all ? (
        <button
          className="group flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl transition hover:bg-brand-soft/50"
          onClick={() =>
            actions({
              title: widget.title,
              description: meta.label,
              label: "Total",
              key: "Total",
              groupBy: "none",
              tickets: ticketsForMetric(all.tickets, widget.metric, referenceDate),
            })
          }
        >
          <div
            className="num bg-clip-text text-6xl font-bold text-transparent"
            style={{ backgroundImage: "linear-gradient(135deg, var(--chart-1), var(--chart-2))" }}
          >
            <AnimatedNumber value={all.value} format={(v) => (v == null ? "—" : fmt(v))} />
          </div>
          <div className="text-sm text-muted-foreground">{meta.label}</div>
          <div className="text-xs text-brand opacity-0 transition group-hover:opacity-100">
            ver {all.tickets.length} chamado(s) →
          </div>
        </button>
      ) : null;
      break;
    }
    case "table": {
      const max = Math.max(...rows.map((r) => r.value), 1);
      const sortKey = {
        // meses ordenam pela data ("2026-11"), não pelo nome
        label: (r: AggregateRow) => (widget.groupBy === "month" ? r.key : r.label),
        value: (r: AggregateRow) => r.value,
        count: (r: AggregateRow) => r.tickets.length,
      }[sort?.column ?? ""];
      const sortedRows = sort && sortKey ? sortRows(rows, sortKey, sort.dir) : rows;
      body = (
        <div className="h-full overflow-auto rounded-lg">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] bg-card text-xs text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
              <tr>
                <SortableTH id="label" sort={sort} onSort={setSort}>
                  {GROUP_BY_LABELS[widget.groupBy]}
                </SortableTH>
                <SortableTH id="value" sort={sort} onSort={setSort} align="right">
                  {meta.label}
                </SortableTH>
                <SortableTH id="count" sort={sort} onSort={setSort} align="right">
                  Chamados
                </SortableTH>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r) => (
                <tr
                  key={r.key}
                  className="group cursor-pointer border-b border-border/60 last:border-0 hover:bg-brand-soft/60"
                  onClick={() => act(r)}
                >
                  <td className="px-3 py-2">
                    <div className="font-medium">{r.label}</div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${(r.value / max) * 100}%`,
                          background: `linear-gradient(90deg, var(--chart-1), var(--chart-2))`,
                        }}
                      />
                    </div>
                  </td>
                  <td className="num px-3 py-2 text-right font-semibold">{fmt(r.value)}</td>
                  <td className="num px-3 py-2 text-right text-muted-foreground">
                    {r.tickets.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      break;
    }
    case "donut": {
      const sum = data.reduce((s, d) => s + d.value, 0);
      const shownLabel = active != null ? data[active] : null;
      body = (
        <div className="flex h-full gap-3">
          <div className="min-w-0 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="58%"
                  outerRadius="88%"
                  paddingAngle={2}
                  cornerRadius={6}
                  stroke="var(--card)"
                  strokeWidth={2}
                  onClick={onItemClick}
                  onMouseEnter={(_: any, i: number) => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  cursor="pointer"
                  animationDuration={700}
                >
                  {data.map((d, i) => (
                    <Cell
                      key={d.key}
                      fill={CHART_COLORS[i % CHART_COLORS.length]}
                      opacity={dim(i)}
                    />
                  ))}
                  <Label
                    position="center"
                    content={({ viewBox }: any) => {
                      const { cx, cy } = viewBox ?? {};
                      return (
                        <g>
                          <text
                            x={cx}
                            y={cy - 4}
                            textAnchor="middle"
                            className="num"
                            style={{ fontSize: 20, fontWeight: 700, fill: "var(--foreground)" }}
                          >
                            {shownLabel
                              ? fmt(shownLabel.value)
                              : METRICS[widget.metric].unit === "count"
                                ? fmt(sum)
                                : ""}
                          </text>
                          <text
                            x={cx}
                            y={cy + 16}
                            textAnchor="middle"
                            style={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          >
                            {shownLabel
                              ? shownLabel.label.slice(0, 18)
                              : METRICS[widget.metric].unit === "count"
                                ? "total"
                                : ""}
                          </text>
                        </g>
                      );
                    }}
                  />
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="flex max-w-[45%] flex-col justify-center gap-1 overflow-y-auto text-xs">
            {data.map((d, i) => (
              <li key={d.key}>
                <button
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition hover:bg-muted",
                    active === i && "bg-muted",
                  )}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onClick={() => act(rows[i])}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ background: CHART_COLORS[i % CHART_COLORS.length] }}
                  />
                  <span className="truncate">{d.label}</span>
                  <span className="num ml-auto pl-2 text-muted-foreground">{fmt(d.value)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
      break;
    }
    case "line":
    case "area": {
      body = (
        <ResponsiveContainer width="100%" height="100%">
          {widget.chart === "line" ? (
            <LineChart
              data={data}
              margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
              onClick={(s: any) => s?.activePayload?.[0] && onItemClick(s.activePayload[0].payload)}
            >
              {gradients}
              <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={52} tickFormatter={(v) => fmt(v)} />
              {tooltip}
              <Line
                type="monotone"
                dataKey="value"
                stroke="var(--chart-1)"
                strokeWidth={2.5}
                dot={{ r: 3, strokeWidth: 2, fill: "var(--card)" }}
                activeDot={{ r: 6, cursor: "pointer", strokeWidth: 2, fill: "var(--card)" }}
                animationDuration={800}
              />
            </LineChart>
          ) : (
            <AreaChart
              data={data}
              margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
              onClick={(s: any) => s?.activePayload?.[0] && onItemClick(s.activePayload[0].payload)}
            >
              {gradients}
              <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} width={52} tickFormatter={(v) => fmt(v)} />
              {tooltip}
              <Area
                type="monotone"
                dataKey="value"
                stroke="var(--chart-1)"
                fill={`url(#${gid}-a)`}
                strokeWidth={2.5}
                activeDot={{ r: 6, cursor: "pointer", strokeWidth: 2, fill: "var(--card)" }}
                animationDuration={800}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      );
      break;
    }
    case "barh":
      body = (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
            onMouseLeave={() => setActive(null)}
          >
            {gradients}
            <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" horizontal={false} />
            <XAxis type="number" {...axisProps} tickFormatter={(v) => fmt(v)} />
            <YAxis type="category" dataKey="label" {...axisProps} width={120} />
            {tooltip}
            <Bar
              dataKey="value"
              fill={`url(#${gid}-h)`}
              radius={[0, 8, 8, 0]}
              maxBarSize={28}
              onClick={onItemClick}
              onMouseEnter={(_: any, i: number) => setActive(i)}
              cursor="pointer"
              animationDuration={700}
            >
              {data.map((d, i) => (
                <Cell key={d.key} opacity={dim(i)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
      break;
    default:
      body = (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
            onMouseLeave={() => setActive(null)}
          >
            {gradients}
            <CartesianGrid strokeDasharray="3 6" stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="label"
              {...axisProps}
              interval={0}
              angle={data.length > 6 ? -25 : 0}
              textAnchor={data.length > 6 ? "end" : "middle"}
              height={data.length > 6 ? 56 : 28}
            />
            <YAxis {...axisProps} width={52} tickFormatter={(v) => fmt(v)} />
            {tooltip}
            <Bar
              dataKey="value"
              fill={`url(#${gid}-v)`}
              radius={[8, 8, 0, 0]}
              maxBarSize={56}
              onClick={onItemClick}
              onMouseEnter={(_: any, i: number) => setActive(i)}
              cursor="pointer"
              animationDuration={700}
            >
              {data.map((d, i) => (
                <Cell key={d.key} opacity={dim(i)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
  }

  return (
    <ChartBody height={height} className="flex flex-col">
      {warn}
      <div className="min-h-0 flex-1">{body}</div>
    </ChartBody>
  );
}
