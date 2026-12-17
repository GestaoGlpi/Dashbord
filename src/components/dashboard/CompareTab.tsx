import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Settings2,
  Ticket,
  Trash2,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import {
  alignedTrend,
  COMPARE_CHART_LABELS,
  compareKpis,
  DEFAULT_COMPARISON_CHARTS,
  groupedComparison,
  highlights,
  PRESET_LABELS,
  presetPeriods,
  ticketsIn,
  type CompareChartType,
  type ComparePeriods,
  type ComparePreset,
  type ComparisonChart,
  type KpiComparison,
} from "@/lib/glpi/compare";
import {
  computeKpis,
  formatDay,
  fmtHours,
  fmtMinutes,
  fmtNumber,
  fmtPct,
} from "@/lib/glpi/metrics";
import {
  formatMetric,
  GROUP_BY_LABELS,
  METRICS,
  newId,
  type GroupBy,
  type MetricId,
} from "@/lib/glpi/widgets";
import { ALL, type DateRange } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";
import { HeightControl } from "./HeightControl";
import {
  CenterMessage,
  ChartBody,
  KpiCard,
  SectionTitle,
  tooltipStyle,
  useDashboard,
} from "./shared";

const COLOR_A = "var(--chart-1)";
const COLOR_B = "var(--chart-3)";

function fmtKpi(v: number | null, unit: KpiComparison["unit"]) {
  if (unit === "pp") return fmtPct(v);
  if (unit === "hours") return fmtHours(v);
  if (unit === "minutes") return fmtMinutes(v);
  return fmtNumber(v);
}

function fmtDiff(row: KpiComparison) {
  if (row.diff == null) return "—";
  const sign = row.diff > 0 ? "+" : "";
  if (row.unit === "pp") return `${sign}${row.diff.toFixed(1).replace(".", ",")} p.p.`;
  if (row.unit === "hours") return `${sign}${row.diff.toFixed(1).replace(".", ",")} h`;
  if (row.unit === "minutes") return `${sign}${Math.round(row.diff)} min`;
  return `${sign}${fmtNumber(row.diff)}`;
}

export function CompareTab() {
  const { allTickets, dataset, options, isAdmin, tvMode } = useDashboard();
  const ref = dataset.referenceDate;
  const [preset, setPreset] = React.useState<ComparePreset>("month");
  const [custom, setCustom] = React.useState<ComparePeriods>(() => presetPeriods("month", ref));
  const [team, setTeam] = React.useState(ALL);
  const [category, setCategory] = React.useState(ALL);
  const [client, setClient] = React.useState(ALL);
  const [editing, setEditing] = React.useState<ComparisonChart | null>(null);
  const [removing, setRemoving] = React.useState<ComparisonChart | null>(null);

  const chartsDoc = useWorkspaceDoc<{ charts: ComparisonChart[] }>("comparison_charts");
  const saveCharts = useSaveDoc<{ charts: ComparisonChart[] }>("comparison_charts");
  const charts = chartsDoc.data?.data?.charts ?? DEFAULT_COMPARISON_CHARTS;

  const periods = preset === "custom" ? custom : presetPeriods(preset, ref);
  const scoped = React.useMemo(
    () =>
      allTickets.filter(
        (t) =>
          (team === ALL || t.team === team) &&
          (category === ALL || t.category === category) &&
          (client === ALL || t.client === client),
      ),
    [allTickets, team, category, client],
  );
  const a = React.useMemo(() => ticketsIn(scoped, periods.a), [scoped, periods.a]);
  const b = React.useMemo(() => ticketsIn(scoped, periods.b), [scoped, periods.b]);
  const kpis = compareKpis(computeKpis(a, ref), computeKpis(b, ref));
  const hl = highlights(a, b, "team", ref);

  const persist = async (next: ComparisonChart[]) => {
    try {
      await saveCharts.mutateAsync({ charts: next });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    }
  };

  const sel = (opts: string[], all: string) => [
    { value: ALL, label: all },
    ...opts.map((o) => ({ value: o, label: o })),
  ];
  const rangeLabel = (r: DateRange) => `${formatDay(r.start)} – ${formatDay(r.end)}`;
  const validCustom = (r: DateRange) => r.start && r.end && r.start <= r.end;

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Comparar períodos"
        description="A · Atual contra B · Referência, por data de abertura. Os períodos e filtros desta aba são independentes do cabeçalho."
        actions={
          isAdmin && !tvMode ? (
            <Button
              onClick={() =>
                setEditing({
                  id: newId("cmp"),
                  title: "Nova comparação",
                  metric: "count",
                  groupBy: "team",
                  type: "bars",
                  height: 360,
                })
              }
            >
              <Plus /> Adicionar gráfico
            </Button>
          ) : undefined
        }
      />

      <Card>
        <CardContent className="space-y-4 pt-4">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESET_LABELS) as ComparePreset[]).map((p) => (
              <button
                key={p}
                onClick={() => {
                  if (p === "custom" && preset !== "custom") setCustom(periods);
                  setPreset(p);
                }}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-all",
                  preset === p
                    ? "border-brand bg-brand text-brand-foreground shadow-md shadow-brand/25"
                    : "bg-card hover:border-brand/40 hover:bg-brand-soft",
                )}
              >
                {PRESET_LABELS[p]}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="grid gap-3 md:grid-cols-4">
              {(["a", "b"] as const).map((k) => (
                <React.Fragment key={k}>
                  <Field label={`${k === "a" ? "A · Atual" : "B · Referência"} — início`}>
                    <Input
                      type="date"
                      value={custom[k].start}
                      onChange={(e) =>
                        setCustom({ ...custom, [k]: { ...custom[k], start: e.target.value } })
                      }
                    />
                  </Field>
                  <Field label="fim">
                    <Input
                      type="date"
                      value={custom[k].end}
                      onChange={(e) =>
                        setCustom({ ...custom, [k]: { ...custom[k], end: e.target.value } })
                      }
                    />
                  </Field>
                </React.Fragment>
              ))}
              {(!validCustom(custom.a) || !validCustom(custom.b)) && (
                <p className="text-xs text-danger md:col-span-4">
                  O início de cada período deve ser anterior ou igual ao fim.
                </p>
              )}
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Equipe">
              <Select value={team} onChange={setTeam} options={sel(options.teams, "Todas")} />
            </Field>
            <Field label="Categoria">
              <Select
                value={category}
                onChange={setCategory}
                options={sel(options.categories, "Todas")}
              />
            </Field>
            <Field label="Cliente">
              <Select value={client} onChange={setClient} options={sel(options.clients, "Todos")} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm" style={{ background: COLOR_A }} />{" "}
              <b>A · Atual:</b> {rangeLabel(periods.a)} ({a.length})
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-sm" style={{ background: COLOR_B }} />{" "}
              <b>B · Referência:</b> {rangeLabel(periods.b)} ({b.length})
            </span>
          </div>
        </CardContent>
      </Card>

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((row) => {
          const better =
            row.diff == null || row.diff === 0
              ? null
              : row.higherIsBetter
                ? row.diff > 0
                : row.diff < 0;
          return (
            <KpiCard
              key={row.key}
              label={row.label}
              amount={row.a}
              format={(v) => fmtKpi(v, row.unit)}
              icon={
                {
                  total: <Ticket />,
                  slaPct: <CheckCircle2 />,
                  avgSolutionHours: <Clock />,
                  avgFirstResponseMin: <MessageSquare />,
                }[row.key]
              }
              delta={
                row.diff == null
                  ? null
                  : {
                      label: `${fmtDiff(row)}${row.unit !== "pp" ? ` · ${row.pct == null ? "variação indisponível" : `${row.pct > 0 ? "+" : ""}${row.pct.toFixed(1).replace(".", ",")}%`}` : ""}`,
                      direction: row.diff > 0 ? "up" : row.diff < 0 ? "down" : "flat",
                      good: better,
                    }
              }
              hint={
                <>
                  B · Referência: <span className="num">{fmtKpi(row.b, row.unit)}</span>
                </>
              }
            />
          );
        })}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="lift flex items-start gap-3 rounded-2xl border border-success/30 bg-success-soft p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-success text-white shadow-md shadow-success/30">
            <TrendingUp className="h-5 w-5" />
          </span>
          <div>
            <div className="text-xs font-medium uppercase text-success">
              Maior evolução (equipe)
            </div>
            <div className="font-medium">
              {hl.best ? `${hl.best.group}: ${hl.best.text}` : "Sem melhora identificada."}
            </div>
          </div>
        </div>
        <div
          className={cn(
            "lift flex items-start gap-3 rounded-2xl border p-4",
            hl.attention ? "border-danger/30 bg-danger-soft" : "bg-card",
          )}
        >
          <span
            className={cn(
              "grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white shadow-md",
              hl.attention ? "bg-danger shadow-danger/30" : "bg-muted-foreground/60",
            )}
          >
            <TriangleAlert className="h-5 w-5" />
          </span>
          <div>
            <div
              className={cn(
                "text-xs font-medium uppercase",
                hl.attention ? "text-danger" : "text-muted-foreground",
              )}
            >
              Ponto de atenção (equipe)
            </div>
            <div className="font-medium">
              {hl.attention
                ? `${hl.attention.group}: ${hl.attention.text}`
                : "Nenhum aumento relevante."}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {charts.map((c) => (
          <Card
            key={c.id}
            className={cn("lift print-avoid-break", c.type === "trend" && "lg:col-span-2")}
          >
            <div className="flex items-start justify-between gap-2 p-4 pb-2">
              <div>
                <h4 className="font-display font-semibold">{c.title}</h4>
                <div className="text-xs text-muted-foreground">
                  {METRICS[c.metric].label}
                  {c.type !== "trend" &&
                    ` · por ${GROUP_BY_LABELS[c.groupBy].toLowerCase()}`} ·{" "}
                  {COMPARE_CHART_LABELS[c.type]}
                </div>
              </div>
              {isAdmin && !tvMode && (
                <div className="no-print flex">
                  <button
                    className="rounded p-1 text-muted-foreground hover:bg-muted"
                    title="Configurar"
                    onClick={() => setEditing(c)}
                  >
                    <Settings2 className="h-4 w-4" />
                  </button>
                  <button
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-danger"
                    title="Excluir"
                    onClick={() => setRemoving(c)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            <div className="px-4 pb-4">
              <ComparisonChartView
                chart={c}
                a={a}
                b={b}
                scoped={scoped}
                periods={periods}
                referenceDate={ref}
              />
            </div>
          </Card>
        ))}
      </div>

      {editing && (
        <ComparisonChartDialog
          value={editing}
          onClose={() => setEditing(null)}
          onSave={async (c) => {
            const exists = charts.some((x) => x.id === c.id);
            await persist(exists ? charts.map((x) => (x.id === c.id ? c : x)) : [...charts, c]);
            setEditing(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title="Excluir gráfico comparativo?"
        description={removing?.title}
        confirmLabel="Excluir"
        onConfirm={() => persist(charts.filter((x) => x.id !== removing!.id))}
      />
    </div>
  );
}

function ComparisonChartView({
  chart,
  a,
  b,
  scoped,
  periods,
  referenceDate,
}: {
  chart: ComparisonChart;
  a: ReturnType<typeof ticketsIn>;
  b: ReturnType<typeof ticketsIn>;
  scoped: ReturnType<typeof ticketsIn>;
  periods: ComparePeriods;
  referenceDate: string;
}) {
  const fmt = (v: number) => formatMetric(v, chart.metric);
  const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false } as const;
  if (!a.length && !b.length) {
    return (
      <ChartBody height={chart.height}>
        <CenterMessage>Sem chamados nos períodos selecionados.</CenterMessage>
      </ChartBody>
    );
  }
  if (chart.type === "trend") {
    const data = alignedTrend(scoped, periods, chart.metric, referenceDate);
    return (
      <ChartBody height={chart.height}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" {...axis} minTickGap={16} />
            <YAxis {...axis} width={48} tickFormatter={(v) => fmt(v)} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v: any) => (v == null ? "—" : fmt(Number(v)))}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line
              name="A · Atual"
              type="monotone"
              dataKey="a"
              stroke={COLOR_A}
              strokeWidth={2}
              dot={false}
              connectNulls={false}
            />
            <Line
              name="B · Referência"
              type="monotone"
              dataKey="b"
              stroke={COLOR_B}
              strokeWidth={2}
              dot={false}
              strokeDasharray="5 4"
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </ChartBody>
    );
  }
  const rows = groupedComparison(a, b, chart.groupBy, chart.metric, referenceDate);
  if (chart.type === "table") {
    const pp = METRICS[chart.metric].unit === "pct";
    return (
      <ChartBody height={chart.height} className="overflow-auto">
        <Table>
          <THead>
            <tr>
              <TH>{GROUP_BY_LABELS[chart.groupBy]}</TH>
              <TH className="text-right">A</TH>
              <TH className="text-right">B</TH>
              <TH className="text-right">Diferença</TH>
              <TH className="text-right">Variação</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.group}>
                <TD>{r.group}</TD>
                <TD className="num text-right">{fmt(r.a)}</TD>
                <TD className="num text-right">{fmt(r.b)}</TD>
                <TD className="num text-right">
                  {pp
                    ? `${r.diff > 0 ? "+" : ""}${r.diff.toFixed(1).replace(".", ",")} p.p.`
                    : `${r.diff > 0 ? "+" : ""}${fmt(r.diff)}`}
                </TD>
                <TD className="num text-right">
                  {r.pct == null
                    ? "—"
                    : `${r.pct > 0 ? "+" : ""}${r.pct.toFixed(1).replace(".", ",")}%`}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </ChartBody>
    );
  }
  return (
    <ChartBody height={chart.height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="group"
            {...axis}
            interval={0}
            angle={rows.length > 6 ? -25 : 0}
            textAnchor={rows.length > 6 ? "end" : "middle"}
            height={rows.length > 6 ? 56 : 28}
          />
          <YAxis {...axis} width={48} tickFormatter={(v) => fmt(v)} />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: any) => fmt(Number(v))}
            cursor={{ fill: "var(--muted)" }}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar
            name="A · Atual"
            dataKey="a"
            fill={COLOR_A}
            radius={[6, 6, 0, 0]}
            maxBarSize={40}
            animationDuration={700}
          />
          <Bar
            name="B · Referência"
            dataKey="b"
            fill={COLOR_B}
            radius={[6, 6, 0, 0]}
            maxBarSize={40}
            animationDuration={700}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartBody>
  );
}

function ComparisonChartDialog({
  value,
  onClose,
  onSave,
}: {
  value: ComparisonChart;
  onClose: () => void;
  onSave: (c: ComparisonChart) => Promise<void>;
}) {
  const [c, setC] = React.useState(value);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Gráfico comparativo</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <Field label="Título">
            <Input
              value={c.title}
              maxLength={120}
              onChange={(e) => setC({ ...c, title: e.target.value })}
            />
          </Field>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Métrica">
              <Select
                value={c.metric}
                onChange={(metric) => setC({ ...c, metric })}
                options={(Object.keys(METRICS) as MetricId[]).map((k) => ({
                  value: k,
                  label: METRICS[k].label,
                }))}
              />
            </Field>
            <Field label="Visualização">
              <Select
                value={c.type}
                onChange={(type) => setC({ ...c, type })}
                options={(Object.keys(COMPARE_CHART_LABELS) as CompareChartType[]).map((k) => ({
                  value: k,
                  label: COMPARE_CHART_LABELS[k],
                }))}
              />
            </Field>
            {c.type !== "trend" && (
              <Field label="Agrupamento">
                <Select
                  value={c.groupBy}
                  onChange={(groupBy) => setC({ ...c, groupBy })}
                  options={(Object.keys(GROUP_BY_LABELS) as GroupBy[])
                    .filter((k) => k !== "month")
                    .map((k) => ({ value: k, label: GROUP_BY_LABELS[k] }))}
                />
              </Field>
            )}
          </div>
          <Field label="Altura">
            <HeightControl value={c.height} onChange={(height) => setC({ ...c, height })} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={busy || !c.title.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave({ ...c, title: c.title.trim() });
              } finally {
                setBusy(false);
              }
            }}
          >
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
