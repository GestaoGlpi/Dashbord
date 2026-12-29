import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, CheckCircle2, Filter, ListTree, Megaphone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { CHANNEL_LABELS } from "@/lib/glpi/charges";
import { listTechnicianChargesFn } from "@/lib/glpi/charges.functions";
import {
  availableMonths,
  computeKpis,
  filterTickets,
  fmtDateTime,
  fmtHours,
  fmtMinutes,
  fmtNumber,
  fmtPct,
  inScope,
  isLate,
  isSolved,
  monthKey,
  type Kpis,
} from "@/lib/glpi/metrics";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import { ALL } from "@/lib/glpi/types";
import { EMPTY_VISUAL_FILTERS } from "@/lib/glpi/widgets";
import { useCharge } from "../charges/ChargeDialog";
import { ChargeRow } from "../charges/ChargeRow";
import { useChargeCandidates } from "../charges/use-charge-candidates";
import { MetricWidgetView } from "../MetricWidgetView";
import { ClockNote, KpiCard, slaTone, uniqueSorted, useDashboard } from "../shared";
import { useTicketDetails } from "../TicketDetails";

/** Situação de um técnico: indicadores contra a equipe, chamados a cobrar, volume e cobranças. */
export function TechnicianPage() {
  const {
    technician: name,
    allTickets,
    filters,
    referenceDate,
    goTo,
    addCrossFilter,
    priority,
  } = useDashboard();
  const openDetails = useTicketDetails();
  const charge = useCharge();

  // período, categoria e cliente do topo valem aqui; equipe e técnico vêm da página
  const scope = React.useMemo(
    () => ({ ...filters, team: ALL, technician: name ?? ALL }),
    [filters, name],
  );
  const now = React.useMemo(() => allTickets.filter((t) => inScope(t, scope)), [allTickets, scope]);
  const inPeriod = React.useMemo(() => filterTickets(allTickets, scope), [allTickets, scope]);
  const teams = React.useMemo(() => uniqueSorted(now.map((t) => t.team)), [now]);
  const teamKpis = React.useMemo<Kpis | null>(() => {
    if (!teams.length) return null;
    const list = filterTickets(allTickets, { ...scope, technician: ALL }).filter((t) =>
      teams.includes(t.team),
    );
    return computeKpis(list, referenceDate);
  }, [allTickets, scope, teams, referenceDate]);
  const k = computeKpis(inPeriod, referenceDate);
  const open = React.useMemo(() => now.filter((t) => !isSolved(t)), [now]);
  const candidates = useChargeCandidates(now, priority);
  const lastYear = React.useMemo(() => {
    const months = new Set(availableMonths(now).slice(-12));
    return now.filter((t) => months.has(monthKey(t.openedAt)));
  }, [now]);

  if (!name || !allTickets.some((t) => t.technician === name))
    return (
      <EmptyState
        icon={<UserRound />}
        title="Nenhum chamado deste técnico"
        action={
          <Button variant="outline" onClick={() => goTo("overview")}>
            <ArrowLeft /> Voltar à Visão geral
          </Button>
        }
      >
        A página usa os chamados carregados no painel.
      </EmptyState>
    );

  const vs = (v: string | null) => (v ? `equipe: ${v}` : undefined);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          size="icon"
          variant="ghost"
          className="no-print -ml-2 h-8 w-8"
          onClick={() => goTo("overview")}
          title="Voltar à Visão geral"
          aria-label="Voltar à Visão geral"
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold leading-tight">{name}</h2>
          <p className="text-xs text-muted-foreground">{teams.join(", ") || "Sem equipe"}</p>
        </div>
        <div className="no-print ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              addCrossFilter({ field: "technician", value: name, label: name });
              goTo("panels");
            }}
            title="Abrir Meus Painéis só com os dados deste técnico"
          >
            <Filter /> Ver nos painéis
          </Button>
          {candidates.length > 0 && (
            <Button size="sm" onClick={() => charge({ items: candidates, recipient: name })}>
              <Megaphone /> Cobrar todos ({candidates.length})
            </Button>
          )}
        </div>
      </div>

      <div className="kpi-strip grid grid-cols-2 lg:grid-cols-5">
        <KpiCard
          label="Chamados"
          amount={k.total}
          format={(v) => fmtNumber(v)}
          hint={teamKpis ? `de ${fmtNumber(teamKpis.total)} da equipe` : undefined}
          onClick={() => openDetails({ title: `Chamados de ${name}`, tickets: inPeriod })}
        />
        <KpiCard
          label="Dentro do SLA"
          amount={k.slaPct}
          format={(v) => fmtPct(v)}
          tone={slaTone(k.slaPct)}
          hint={vs(teamKpis && fmtPct(teamKpis.slaPct))}
          onClick={() =>
            openDetails({
              title: `Fora do SLA · ${name}`,
              tickets: inPeriod.filter((t) => isLate(t, referenceDate)),
            })
          }
        />
        <KpiCard
          label="Solução média"
          amount={k.avgSolutionHours}
          format={fmtHours}
          hint={vs(teamKpis && fmtHours(teamKpis.avgSolutionHours))}
        />
        <KpiCard
          label="1ª resposta média"
          amount={k.avgFirstResponseMin}
          format={fmtMinutes}
          hint={vs(teamKpis && fmtMinutes(teamKpis.avgFirstResponseMin))}
        />
        <KpiCard
          label="Em aberto agora"
          amount={open.length}
          format={(v) => fmtNumber(v)}
          hint="de qualquer período"
          onClick={() => openDetails({ title: `Em aberto · ${name}`, tickets: open })}
        />
      </div>
      <ClockNote />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="overflow-hidden">
          <Header
            title="Precisa de ação"
            description="Em aberto agora, de qualquer período"
            action={
              open.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openDetails({ title: `Em aberto · ${name}`, tickets: open })}
                >
                  <ListTree /> Todos em aberto ({open.length})
                </Button>
              )
            }
          />
          {candidates.length ? (
            <ul className="max-h-[440px] divide-y overflow-y-auto">
              {candidates.map((c) => (
                <ChargeRow key={c.ticket.id} candidate={c} compact />
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-success" /> Nenhum chamado parado ou com SLA em
              risco.
            </p>
          )}
        </Card>
        <ChargeHistory name={name} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <Header title="Chamados por mês" description="Últimos 12 meses com chamados" />
          <div className="p-4">
            <MetricWidgetView
              tickets={lastYear}
              height={240}
              widget={{
                title: `Chamados por mês · ${name}`,
                chart: "bar",
                metric: "count",
                groupBy: "month",
                limit: 0,
                filters: EMPTY_VISUAL_FILTERS,
              }}
            />
          </div>
        </Card>
        <Card>
          <Header title="Categorias" description="No período escolhido no topo" />
          <div className="p-4">
            <MetricWidgetView
              tickets={inPeriod}
              height={240}
              widget={{
                title: `Categorias · ${name}`,
                chart: "barh",
                metric: "count",
                groupBy: "category",
                limit: 8,
                filters: EMPTY_VISUAL_FILTERS,
              }}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}

function Header({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

/** Cobranças já feitas a este técnico. */
function ChargeHistory({ name }: { name: string }) {
  const { allTickets, glpiBaseUrl } = useDashboard();
  const list = useServerFn(listTechnicianChargesFn);
  const q = useQuery({
    queryKey: ["charges", "technician", name],
    queryFn: () => list({ data: { technician: name } }),
    staleTime: 30_000,
  });
  const titles = React.useMemo(() => new Map(allTickets.map((t) => [t.id, t.title])), [allTickets]);
  return (
    <Card className="overflow-hidden">
      <Header title="Histórico de cobranças" description="Mais recentes primeiro" />
      {q.isLoading ? (
        <div className="space-y-2 p-4">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : q.data?.length ? (
        <ul className="max-h-[440px] divide-y overflow-y-auto text-sm">
          {q.data.map((c, i) => {
            const url = glpiTicketUrl(glpiBaseUrl, c.ticketId);
            return (
              <li key={i} className="px-4 py-2.5">
                <div className="flex min-w-0 items-baseline gap-2">
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="num shrink-0 text-brand hover:underline"
                    >
                      #{c.ticketId}
                    </a>
                  ) : (
                    <span className="num shrink-0">#{c.ticketId}</span>
                  )}
                  <span className="truncate">{titles.get(c.ticketId) ?? ""}</span>
                </div>
                <div className="num text-xs text-muted-foreground">
                  {fmtDateTime(c.at)} · por {c.by} · {CHANNEL_LABELS[c.channel]}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-8 text-sm text-muted-foreground">
          {q.error ? "Não foi possível carregar o histórico." : "Nenhuma cobrança registrada."}
        </p>
      )}
    </Card>
  );
}
