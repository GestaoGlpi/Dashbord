import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderOpen,
  MessageSquare,
  RotateCcw,
  Ticket as TicketIcon,
  Timer,
} from "lucide-react";
import {
  availableMonths,
  computeKpis,
  dayKey,
  filterTickets,
  fmtHours,
  fmtMinutes,
  fmtNumber,
  fmtPct,
  isLate,
  isSolved,
  monthKey,
  partialNote,
  periodInProgress,
  previousPeriodFilters,
  type Kpis,
} from "@/lib/glpi/metrics";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getKpiSourceValuesFn } from "@/lib/glpi/kpi-sources.functions";
import { keepLastValidKpis, type KpiSourceValue, type SummaryKpiKey } from "@/lib/glpi/json-source";
import { useChargeCandidates } from "./charges/use-charge-candidates";
import { DataIssue } from "./DataIssue";
import { deltaFrom, KpiCard, PartialNote, useDashboard, slaTone, type KpiDelta } from "./shared";
import { useTicketDetails } from "./TicketDetails";

/** KPIs executivos; cada cartão abre o detalhamento dos chamados que o originam. */
type KpiCardProps = React.ComponentProps<typeof KpiCard>;
const SourceCtx = React.createContext<Partial<Record<SummaryKpiKey, KpiSourceValue>>>({});

/** Quadrado do resumo: usa a fonte JSON configurada para ele (se houver) ou os chamados carregados. */
function Kpi({
  sk,
  higherIsBetter,
  ...props
}: KpiCardProps & { sk: SummaryKpiKey; higherIsBetter: boolean }) {
  const { isSharedDataset } = useDashboard();
  const ov = React.useContext(SourceCtx)[sk];
  if (!ov) {
    if (isSharedDataset) return <KpiCard {...props} />;
    // nenhum chamado carregado: não mostra "0" como se fosse um resultado
    return (
      <KpiCard
        {...props}
        amount={null}
        tone="default"
        trend={undefined}
        delta={null}
        onClick={undefined}
        hint="Sem dados"
      />
    );
  }
  const pp = sk === "slaPct" || sk === "reopenPct";
  const fixedPeriod = ov.periodActive && !ov.periodApplied;
  const ignored = ov.ignored ?? [];
  const hint = ov.hiddenByTeam ? (
    <span title={`A fonte “${ov.sourceName}” é de outra equipe`}>Sem dados para esta equipe</span>
  ) : ov.error ? (
    <DataIssue
      details={ov.error}
      hint={`A fonte “${ov.sourceName}” não respondeu como esperado. Uma nova tentativa é feita a cada atualização.`}
    />
  ) : ov.staleError ? (
    <DataIssue
      label="Valor anterior"
      tone="warning"
      details={ov.staleError}
      hint={`A última atualização da fonte “${ov.sourceName}” falhou; este é o último valor recebido.`}
    />
  ) : (
    <span
      title={
        fixedPeriod
          ? `Fonte ${ov.sourceName}: o período é definido no PowerDash e não segue o filtro do painel`
          : ignored.length
            ? `Fonte ${ov.sourceName}: não tem coluna para filtrar por ${ignored.join(", ")}`
            : `Fonte ${ov.sourceName}`
      }
    >
      {ov.sourceName}
      {fixedPeriod && " · período fixo"}
      {ignored.length > 0 && ` · sem filtro de ${ignored.join(", ")}`}
    </span>
  );
  // cor só quando há valor (e, em "Fora do SLA", só quando há atrasos)
  const tone =
    ov.value == null
      ? "default"
      : sk === "slaPct"
        ? slaTone(ov.value)
        : sk === "late"
          ? ov.value > 0
            ? "danger"
            : "default"
          : "default";
  return (
    <KpiCard
      {...props}
      tone={tone}
      amount={ov.value}
      trend={undefined}
      onClick={undefined}
      delta={
        ov.previous == null
          ? null
          : sk === "total"
            ? neutralDelta(deltaFrom(ov.value, ov.previous, higherIsBetter))
            : deltaFrom(ov.value, ov.previous, higherIsBetter, pp ? "pp" : "pct")
      }
      hint={hint}
    />
  );
}

/** Volume de chamados: a variação informa, mas não é boa nem ruim. */
const neutralDelta = (d: KpiDelta | null) => d && { ...d, good: null };

/** Indicadores da Visão geral; os demais aparecem em "Ver todos". */
const MAIN: SummaryKpiKey[] = ["total", "slaPct", "avgSolution", "open"];
const EXPANDED_KEY = "pontestur.kpis-expandidos";

/**
 * @param variant "main": quatro principais, com opção de ver todos;
 * "sources": só os que têm fonte JSON (usado quando não há chamados carregados).
 */
export const ExecutiveSummary = React.memo(function ExecutiveSummary({
  variant = "main",
}: {
  variant?: "main" | "sources";
}) {
  const { params } = useDashboard();
  const qc = useQueryClient();
  const getSources = useServerFn(getKpiSourceValuesFn);
  const queryKey = ["json", "kpi-sources", params];
  const sources = useQuery({
    queryKey,
    // fonte que falhou mantém o último valor válido (com os mesmos filtros)
    queryFn: async () =>
      keepLastValidKpis(qc.getQueryData(queryKey), await getSources({ data: { params } })),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return (
    <SourceCtx.Provider value={sources.data ?? {}}>
      <ExecutiveSummaryCards variant={variant} />
    </SourceCtx.Provider>
  );
});

function ExecutiveSummaryCards({ variant }: { variant: "main" | "sources" }) {
  const { tickets, allTickets, scopedTickets, filters, referenceDate, tvMode, priority } =
    useDashboard();
  const sources = React.useContext(SourceCtx);
  const [expanded, setExpanded] = React.useState(
    () => typeof localStorage !== "undefined" && localStorage.getItem(EXPANDED_KEY) === "1",
  );
  const toggle = () => {
    localStorage.setItem(EXPANDED_KEY, expanded ? "0" : "1");
    setExpanded(!expanded);
  };
  const shows = (sk: SummaryKpiKey) =>
    variant === "sources" ? !!sources[sk] : expanded || MAIN.includes(sk);
  const open = useTicketDetails();
  const k = React.useMemo(() => computeKpis(tickets, referenceDate), [tickets, referenceDate]);
  const today = dayKey(referenceDate);
  const prevF = React.useMemo(() => previousPeriodFilters(filters, today), [filters, today]);
  const prev = React.useMemo(
    () => (prevF ? computeKpis(filterTickets(allTickets, prevF), referenceDate) : null),
    [allTickets, prevF, referenceDate],
  );
  const partial =
    variant === "main" && prevF?.range && periodInProgress(filters, today)
      ? `${partialNote(prevF.range)} Tempos e SLA contam só os resolvidos e podem mudar.`
      : null;
  const solved = React.useMemo(() => tickets.filter(isSolved), [tickets]);

  // Tendência mensal (últimos 12 meses, mesmos filtros, sem o período)
  const series = React.useMemo(() => {
    const months = availableMonths(scopedTickets).slice(-12);
    const byMonth = new Map<string, typeof scopedTickets>();
    for (const t of scopedTickets) {
      const m = monthKey(t.openedAt);
      if (!byMonth.has(m)) byMonth.set(m, []);
      byMonth.get(m)!.push(t);
    }
    const ks = months.map((m) => computeKpis(byMonth.get(m) ?? [], referenceDate));
    const pick = (f: (k: Kpis) => number | null) => ks.map(f);
    return {
      total: pick((x) => x.total),
      sla: pick((x) => x.slaPct),
      sol: pick((x) => x.avgSolutionHours),
      fr: pick((x) => x.avgFirstResponseMin),
      open: pick((x) => x.open),
      late: pick((x) => x.late),
      reopen: pick((x) => x.reopenPct),
      reopened: pick((x) => x.reopened),
    };
  }, [scopedTickets, referenceDate]);

  const reopenHint = k.reopenCoverage
    ? `histórico em ${fmtNumber(k.reopenCoverage)} de ${fmtNumber(k.total)}`
    : "Sem histórico de reabertura";
  const toCharge = useChargeCandidates(tickets, priority).filter(
    (c) => c.assessment.level === "critical",
  ).length;

  if (tvMode) {
    return (
      <div className="animate-fade-in grid grid-cols-2 gap-4 lg:grid-cols-4">
        <PartialNote text={partial} className="col-span-full order-last" />
        <Kpi
          sk="total"
          higherIsBetter={false}
          large
          label="Volume"
          amount={k.total}
          format={(v) => fmtNumber(v)}
          icon={<TicketIcon />}
          trend={series.total}
          delta={prev ? neutralDelta(deltaFrom(k.total, prev.total, false)) : null}
        />
        <Kpi
          sk="slaPct"
          higherIsBetter={true}
          large
          label="Dentro do SLA"
          amount={k.slaPct}
          format={(v) => fmtPct(v)}
          tone={slaTone(k.slaPct)}
          icon={<CheckCircle2 />}
          trend={series.sla}
          delta={prev ? deltaFrom(k.slaPct, prev.slaPct, true, "pp") : null}
        />
        <Kpi
          sk="avgSolution"
          higherIsBetter={false}
          large
          label="Solução média"
          amount={k.avgSolutionHours}
          format={fmtHours}
          hint="em horas corridas"
          icon={<Clock />}
          trend={series.sol}
          delta={prev ? deltaFrom(k.avgSolutionHours, prev.avgSolutionHours, false) : null}
        />
        <Kpi
          sk="reopenPct"
          higherIsBetter={false}
          large
          label="Reaberturas"
          amount={k.reopenCoverage ? k.reopenPct : null}
          format={(v) => (k.reopenCoverage ? fmtPct(v) : "Indisponível")}
          hint={reopenHint}
          icon={<RotateCcw />}
          trend={series.reopen}
        />
      </div>
    );
  }

  if (variant === "sources" && !Object.keys(sources).length) return null;
  return (
    <div className="space-y-2">
      <div className="kpi-strip animate-fade-in grid grid-cols-2 md:grid-cols-4">
        {shows("total") && (
          <Kpi
            sk="total"
            higherIsBetter={false}
            label="Chamados"
            amount={k.total}
            format={(v) => fmtNumber(v)}
            icon={<TicketIcon />}
            trend={series.total}
            delta={prev ? neutralDelta(deltaFrom(k.total, prev.total, false)) : null}
            onClick={() => open({ title: "Todos os chamados", tickets })}
          />
        )}
        {shows("slaPct") && (
          <Kpi
            sk="slaPct"
            higherIsBetter={true}
            label="Dentro do SLA"
            amount={k.slaPct}
            format={(v) => fmtPct(v)}
            tone={slaTone(k.slaPct)}
            icon={<CheckCircle2 />}
            trend={series.sla}
            delta={prev ? deltaFrom(k.slaPct, prev.slaPct, true, "pp") : null}
            onClick={() => open({ title: "Chamados solucionados (base do SLA)", tickets: solved })}
          />
        )}
        {shows("avgSolution") && (
          <Kpi
            sk="avgSolution"
            higherIsBetter={false}
            label="Solução média"
            amount={k.avgSolutionHours}
            format={fmtHours}
            hint="em horas corridas"
            icon={<Clock />}
            trend={series.sol}
            delta={prev ? deltaFrom(k.avgSolutionHours, prev.avgSolutionHours, false) : null}
            onClick={() => open({ title: "Chamados com solução informada", tickets: solved })}
          />
        )}
        {shows("avgFirstResponse") && (
          <Kpi
            sk="avgFirstResponse"
            higherIsBetter={false}
            label="1ª resposta média"
            amount={k.avgFirstResponseMin}
            format={fmtMinutes}
            hint="em horas corridas"
            icon={<MessageSquare />}
            trend={series.fr}
            delta={prev ? deltaFrom(k.avgFirstResponseMin, prev.avgFirstResponseMin, false) : null}
            onClick={() => open({ title: "Chamados (primeira resposta)", tickets })}
          />
        )}
        {shows("open") && (
          <Kpi
            sk="open"
            higherIsBetter={false}
            label="Em aberto"
            amount={k.open}
            format={(v) => fmtNumber(v)}
            hint={
              toCharge ? (
                <span className="font-medium text-danger">{fmtNumber(toCharge)} para cobrar</span>
              ) : undefined
            }
            icon={<FolderOpen />}
            trend={series.open}
            onClick={() =>
              open({ title: "Chamados em aberto", tickets: tickets.filter((t) => !isSolved(t)) })
            }
          />
        )}
        {shows("late") && (
          <Kpi
            sk="late"
            higherIsBetter={false}
            label="Fora do SLA"
            amount={k.late}
            format={(v) => fmtNumber(v)}
            tone={k.late ? "danger" : "default"}
            icon={<AlertTriangle />}
            trend={series.late}
            delta={prev ? deltaFrom(k.late, prev.late, false) : null}
            onClick={() =>
              open({
                title: "Chamados fora do SLA (24 h)",
                tickets: tickets.filter((t) => isLate(t, referenceDate)),
              })
            }
          />
        )}
        {shows("reopenPct") && (
          <Kpi
            sk="reopenPct"
            higherIsBetter={false}
            label="% Reabertura"
            amount={k.reopenCoverage ? k.reopenPct : null}
            format={(v) => (k.reopenCoverage ? fmtPct(v) : "—")}
            hint={reopenHint}
            icon={<RotateCcw />}
            trend={series.reopen}
            onClick={() =>
              open({
                title: "Chamados reabertos",
                tickets: tickets.filter((t) => t.reopened === true),
              })
            }
          />
        )}
        {shows("reopened") && (
          <Kpi
            sk="reopened"
            higherIsBetter={false}
            label="Reabertos"
            amount={k.reopenCoverage ? k.reopened : null}
            format={(v) => (k.reopenCoverage ? fmtNumber(v) : "—")}
            icon={<Timer />}
            trend={series.reopened}
            onClick={() =>
              open({
                title: "Chamados reabertos",
                tickets: tickets.filter((t) => t.reopened === true),
              })
            }
          />
        )}
      </div>
      <PartialNote text={partial} />
      {variant === "main" && (
        <button
          onClick={toggle}
          aria-expanded={expanded}
          className="no-print text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {expanded ? "Ver só os principais" : "Ver todos os indicadores"}
        </button>
      )}
    </div>
  );
}
