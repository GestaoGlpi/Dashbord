import * as React from "react";
import { ArrowRight, CheckCircle2, CloudDownload, Database, FileUp, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Segmented } from "@/components/ui/misc";
import { isOpen } from "@/lib/glpi/charges";
import { fmtNumber } from "@/lib/glpi/metrics";
import { workload } from "@/lib/glpi/workload";
import { ChargeRow } from "../charges/ChargeRow";
import { useChargeCandidates } from "../charges/use-charge-candidates";
import { ExecutiveSummary } from "../ExecutiveSummary";
import { useDashboard } from "../shared";
import { useTicketDetails } from "../TicketDetails";

const MAX_ACTIONS = 6;

/** Tela inicial: como estamos, o que precisa de ação e quem está com mais chamados. */
export function OverviewTab() {
  const { isSharedDataset } = useDashboard();
  if (!isSharedDataset) return <NoTickets />;
  return (
    <div className="space-y-5">
      <ExecutiveSummary />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ActionList />
        <Workload />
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
  const { scopedTickets, goTo } = useDashboard();
  const candidates = useChargeCandidates(scopedTickets);
  const critical = candidates.filter((c) => c.assessment.level === "critical").length;
  return (
    <Card className="overflow-hidden">
      <PanelHeader
        title="Precisa de ação"
        description={
          candidates.length
            ? `${fmtNumber(critical)} crítico(s) e ${fmtNumber(candidates.length - critical)} em atenção agora`
            : "Em aberto agora, de qualquer período"
        }
      >
        {candidates.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => goTo("charges")}>
            Ver todos <ArrowRight />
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
  const { scopedTickets } = useDashboard();
  const candidates = useChargeCandidates(scopedTickets);
  const openDetails = useTicketDetails();
  const [by, setBy] = React.useState<"technician" | "team">("technician");
  const rows = React.useMemo(
    () => workload(scopedTickets, candidates, by),
    [scopedTickets, candidates, by],
  );
  const total = React.useMemo(() => scopedTickets.filter(isOpen).length, [scopedTickets]);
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
                onClick={() => openDetails({ title: `Em aberto · ${r.name}`, tickets: r.tickets })}
                title="Ver os chamados"
                className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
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
                        {fmtNumber(r.critical)} crítico(s)
                      </span>
                    )}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-muted"
                >
                  <span className="bg-danger" style={{ width: `${(r.critical / max) * 100}%` }} />
                  <span className="bg-warning" style={{ width: `${(r.attention / max) * 100}%` }} />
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

/** Sem chamados: mostra só os indicadores com fonte JSON e como carregar o restante. */
function NoTickets() {
  const { isAdmin, goTo } = useDashboard();
  return (
    <div className="space-y-5">
      <ExecutiveSummary variant="sources" />
      <EmptyState
        icon={<Database />}
        title="Carregue os chamados para ver a Visão geral"
        action={
          isAdmin ? (
            <Button onClick={() => goTo("settings")}>
              <Settings2 /> Abrir Configurações
            </Button>
          ) : undefined
        }
      >
        {isAdmin ? (
          <>
            O que precisa de ação e a carga por técnico vêm da lista de chamados, que os JSONs do
            PowerDash não trazem. Escolha uma origem:
            <span className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5" /> Banco do GLPI
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CloudDownload className="h-3.5 w-3.5" /> API do GLPI
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileUp className="h-3.5 w-3.5" /> Arquivo CSV
              </span>
            </span>
          </>
        ) : (
          "Aguarde um administrador carregar os dados."
        )}
      </EmptyState>
    </div>
  );
}
