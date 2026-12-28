import * as React from "react";
import { CheckCircle2, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Segmented } from "@/components/ui/misc";
import { isOpen } from "@/lib/glpi/charges";
import { fmtNumber } from "@/lib/glpi/metrics";
import { workload } from "@/lib/glpi/workload";
import { ChargeRow } from "../charges/ChargeRow";
import { useChargeCandidates } from "../charges/use-charge-candidates";
import { ExecutiveSummary } from "../ExecutiveSummary";
import { PriorityClientsCard } from "../priority/PriorityClientsCard";
import { SetupChecklist } from "../onboarding/SetupChecklist";
import { useDashboard } from "../shared";
import { normName } from "../technician/TechnicianLink";
import { useTicketDetails } from "../TicketDetails";
import { plural } from "@/lib/utils";

const MAX_ACTIONS = 6;

/** Tela inicial: como estamos, o que precisa de ação e quem está com mais chamados. */
export function OverviewTab() {
  const { isSharedDataset } = useDashboard();
  if (!isSharedDataset) return <NoTickets />;
  return (
    <div className="space-y-5">
      <SetupChecklist />
      <ExecutiveSummary />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ActionList />
        <div className="space-y-4">
          <PriorityClientsCard />
          <Workload />
        </div>
      </div>
    </div>
  );
}

function PanelHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}

/** Chamados mais críticos, de qualquer período. */
function ActionList() {
  const { scopedTickets, priority, goTo } = useDashboard();
  const candidates = useChargeCandidates(scopedTickets, priority);
  const critical = candidates.filter((c) => c.assessment.level === "critical").length;
  return (
    <Card className="overflow-hidden">
      <PanelHeader
        title="Precisa de ação"
        description={
          candidates.length
            ? `${plural(critical, "crítico")} e ${fmtNumber(candidates.length - critical)} em atenção agora`
            : "Em aberto agora, de qualquer período"
        }
      >
        {candidates.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => goTo("charges")}>
            Ver todos
          </Button>
        )}
      </PanelHeader>
      {candidates.length ? (
        <ul className="divide-y">
          {candidates.slice(0, MAX_ACTIONS).map((c) => (
            <ChargeRow key={c.ticket.id} candidate={c} showTechnician compact />
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 px-4 py-8 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" /> Nenhum chamado parado ou com SLA em
          risco.
        </p>
      )}
    </Card>
  );
}

/** Chamados em aberto por técnico ou equipe, com a parte crítica destacada. */
function Workload() {
  const { scopedTickets, priority, knownTechnicians, openTechnician } = useDashboard();
  const candidates = useChargeCandidates(scopedTickets, priority);
  const openDetails = useTicketDetails();
  const [by, setBy] = React.useState<"technician" | "team">("technician");
  const rows = React.useMemo(
    () => workload(scopedTickets, candidates, by),
    [scopedTickets, candidates, by],
  );
  const total = React.useMemo(() => scopedTickets.filter(isOpen).length, [scopedTickets]);
  const hasPage = (name: string) => by === "technician" && knownTechnicians.has(normName(name));
  const max = Math.max(1, ...rows.map((r) => r.open));
  return (
    <Card className="overflow-hidden">
      <PanelHeader
        title="Carga de trabalho"
        description={`${fmtNumber(total)} em aberto agora, de qualquer período`}
      >
        <Segmented
          value={by}
          onChange={setBy}
          className="text-xs [&_button]:px-2.5 [&_button]:py-1"
          options={[
            { value: "technician", label: "Técnico" },
            { value: "team", label: "Equipe" },
          ]}
        />
      </PanelHeader>
      {rows.length ? (
        <ul className="max-h-[420px] divide-y overflow-y-auto">
          {rows.map((r) => (
            <li key={r.name}>
              <button
                onClick={() =>
                  hasPage(r.name)
                    ? openTechnician(r.name)
                    : openDetails({ title: `Em aberto · ${r.name}`, tickets: r.tickets })
                }
                title={hasPage(r.name) ? "Ver a página do técnico" : "Ver os chamados"}
                className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:-outline-offset-2"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-sm">
                    {r.name}
                    {by === "technician" && (
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        {r.teams.join(", ")}
                      </span>
                    )}
                  </span>
                  <span className="num shrink-0 text-sm">
                    <b className="font-semibold">{fmtNumber(r.open)}</b>
                    {r.critical > 0 && (
                      <span className="ml-1.5 text-xs text-danger">
                        {plural(r.critical, "crítico")}
                      </span>
                    )}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="mt-1.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-muted"
                >
                  <span className="bg-danger" style={{ width: `${(r.critical / max) * 100}%` }} />
                  <span
                    className="bg-[var(--chart-2)]"
                    style={{ width: `${(r.attention / max) * 100}%` }}
                  />
                  <span
                    className="bg-neutral/50"
                    style={{ width: `${((r.open - r.critical - r.attention) / max) * 100}%` }}
                  />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-8 text-sm text-muted-foreground">Nenhum chamado em aberto.</p>
      )}
    </Card>
  );
}

/** Sem chamados: os indicadores com fonte JSON e, para administradores, os primeiros passos. */
function NoTickets() {
  const { isAdmin } = useDashboard();
  return (
    <div className="space-y-5">
      <ExecutiveSummary variant="sources" />
      {isAdmin ? (
        <>
          <SetupChecklist />
          <p className="text-[13px] text-muted-foreground">
            O que precisa de ação e a carga por técnico vêm da lista de chamados, que os JSONs do
            PowerDash não trazem.
          </p>
        </>
      ) : (
        <EmptyState icon={<Database />} title="Chamados ainda não carregados">
          Aguarde um administrador carregar os dados.
        </EmptyState>
      )}
    </div>
  );
}
