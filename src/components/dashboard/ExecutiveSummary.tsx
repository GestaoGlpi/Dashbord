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
  filterTickets,
  fmtHours,
  fmtMinutes,
  fmtNumber,
  fmtPct,
  isLate,
  isSolved,
  monthKey,
  previousPeriodFilters,
  type Kpis,
} from "@/lib/glpi/metrics";
import { ALL } from "@/lib/glpi/types";
import { deltaFrom, KpiCard, useDashboard } from "./shared";
import { useTicketDetails } from "./TicketDetails";

/** KPIs executivos; cada cartão abre o detalhamento dos chamados que o originam. */
export function ExecutiveSummary() {
  const { tickets, allTickets, filters, referenceDate, tvMode } = useDashboard();
  const open = useTicketDetails();
  const k = computeKpis(tickets, referenceDate);
  const prevF = previousPeriodFilters(filters);
  const prev = prevF ? computeKpis(filterTickets(allTickets, prevF), referenceDate) : null;
  const solved = tickets.filter(isSolved);

  // Tendência mensal (últimos 12 meses, mesmos filtros de equipe/cliente)
  const series = React.useMemo(() => {
    const scoped = allTickets.filter(
      (t) =>
        (filters.team === ALL || t.team === filters.team) &&
        (filters.client === ALL || t.client === filters.client),
    );
    const months = availableMonths(scoped).slice(-12);
    const byMonth = new Map<string, typeof scoped>();
    for (const t of scoped) {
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
  }, [allTickets, filters.team, filters.client, referenceDate]);

  const reopenHint = k.reopenCoverage
    ? `histórico em ${fmtNumber(k.reopenCoverage)} de ${fmtNumber(k.total)}`
    : "Sem histórico de reabertura";
  const slaTone =
    k.slaPct == null
      ? "default"
      : k.slaPct >= 85
        ? "success"
        : k.slaPct >= 70
          ? "warning"
          : "danger";

  if (tvMode) {
    return (
      <div className="stagger grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          large
          label="Volume"
          amount={k.total}
          format={(v) => fmtNumber(v)}
          icon={<TicketIcon />}
          trend={series.total}
          delta={prev ? deltaFrom(k.total, prev.total, false) : null}
        />
        <KpiCard
          large
          label="Dentro do SLA"
          amount={k.slaPct}
          format={(v) => fmtPct(v)}
          tone={slaTone}
          icon={<CheckCircle2 />}
          trend={series.sla}
          delta={prev ? deltaFrom(k.slaPct, prev.slaPct, true, "pp") : null}
        />
        <KpiCard
          large
          label="Solução média"
          amount={k.avgSolutionHours}
          format={fmtHours}
          icon={<Clock />}
          trend={series.sol}
          delta={prev ? deltaFrom(k.avgSolutionHours, prev.avgSolutionHours, false) : null}
        />
        <KpiCard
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

  return (
    <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
      <KpiCard
        label="Chamados"
        amount={k.total}
        format={(v) => fmtNumber(v)}
        icon={<TicketIcon />}
        trend={series.total}
        delta={prev ? deltaFrom(k.total, prev.total, false) : null}
        onClick={() => open({ title: "Todos os chamados", tickets })}
      />
      <KpiCard
        label="Dentro do SLA"
        amount={k.slaPct}
        format={(v) => fmtPct(v)}
        tone={slaTone}
        icon={<CheckCircle2 />}
        trend={series.sla}
        delta={prev ? deltaFrom(k.slaPct, prev.slaPct, true, "pp") : null}
        onClick={() => open({ title: "Chamados solucionados (base do SLA)", tickets: solved })}
      />
      <KpiCard
        label="Solução média"
        amount={k.avgSolutionHours}
        format={fmtHours}
        icon={<Clock />}
        trend={series.sol}
        delta={prev ? deltaFrom(k.avgSolutionHours, prev.avgSolutionHours, false) : null}
        onClick={() => open({ title: "Chamados com solução informada", tickets: solved })}
      />
      <KpiCard
        label="1ª resposta média"
        amount={k.avgFirstResponseMin}
        format={fmtMinutes}
        icon={<MessageSquare />}
        trend={series.fr}
        delta={prev ? deltaFrom(k.avgFirstResponseMin, prev.avgFirstResponseMin, false) : null}
        onClick={() => open({ title: "Chamados (primeira resposta)", tickets })}
      />
      <KpiCard
        label="Em aberto"
        amount={k.open}
        format={(v) => fmtNumber(v)}
        tone={k.open ? "warning" : "default"}
        icon={<FolderOpen />}
        trend={series.open}
        onClick={() =>
          open({ title: "Chamados em aberto", tickets: tickets.filter((t) => !isSolved(t)) })
        }
      />
      <KpiCard
        label="Fora do SLA"
        amount={k.late}
        format={(v) => fmtNumber(v)}
        tone={k.late ? "danger" : "success"}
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
      <KpiCard
        label="% Reabertura"
        amount={k.reopenCoverage ? k.reopenPct : null}
        format={(v) => (k.reopenCoverage ? fmtPct(v) : "—")}
        hint={reopenHint}
        icon={<RotateCcw />}
        trend={series.reopen}
        onClick={() =>
          open({ title: "Chamados reabertos", tickets: tickets.filter((t) => t.reopened === true) })
        }
      />
      <KpiCard
        label="Reabertos"
        amount={k.reopenCoverage ? k.reopened : null}
        format={(v) => (k.reopenCoverage ? fmtNumber(v) : "—")}
        icon={<Timer />}
        trend={series.reopened}
        onClick={() =>
          open({ title: "Chamados reabertos", tickets: tickets.filter((t) => t.reopened === true) })
        }
      />
    </div>
  );
}
