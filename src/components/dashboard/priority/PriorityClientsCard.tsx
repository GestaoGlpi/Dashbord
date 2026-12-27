import * as React from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatElapsed, isOpen } from "@/lib/glpi/charges";
import { fmtNumber } from "@/lib/glpi/metrics";
import { sameClient } from "@/lib/glpi/priority-clients";
import { useChargeCandidates } from "../charges/use-charge-candidates";
import { useDashboard } from "../shared";
import { useTicketDetails } from "../TicketDetails";

/** Os clientes prioritários e os chamados urgentes de cada um, agora. */
export function PriorityClientsCard() {
  const { scopedTickets, priority, isAdmin, goTo } = useDashboard();
  const candidates = useChargeCandidates(scopedTickets, priority);
  const openDetails = useTicketDetails();
  if (!priority) return null;
  const urgent = candidates.filter((c) => c.assessment.urgent);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Clientes prioritários</h2>
          <p className="text-xs text-muted-foreground">
            {urgent.length
              ? `${fmtNumber(urgent.length)} urgente(s) agora`
              : "Nenhum urgente agora"}{" "}
            · resolver em até {formatElapsed(priority.resolveHours)}
          </p>
        </div>
        {isAdmin && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Configurar clientes prioritários"
            title="Configurar clientes prioritários"
            onClick={() => goTo("settings", { settings: "avisos" })}
          >
            <Settings2 />
          </Button>
        )}
      </div>
      <ol className="divide-y">
        {priority.clients.map((name, i) => {
          const mine = urgent.filter((c) => sameClient(c.ticket.client, name));
          // já vem na ordem: o prazo mais apertado que ainda dá para cumprir, depois os vencidos
          const left = mine[0]?.assessment.urgent?.hoursLeft ?? 0;
          const overdue = mine.filter((c) => c.assessment.urgent!.hoursLeft < 0).length;
          return (
            <li key={name}>
              <button
                disabled={!mine.length}
                onClick={() =>
                  openDetails({
                    title: `Urgentes · ${name}`,
                    tickets: mine.map((c) => c.ticket).filter(isOpen),
                  })
                }
                className="flex w-full items-baseline gap-3 px-4 py-2.5 text-left text-sm transition-colors enabled:hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
              >
                <span className="num w-4 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                {mine.length ? (
                  <span className="shrink-0 text-right">
                    <b className="num font-semibold text-danger">{fmtNumber(mine.length)}</b>
                    <span className="ml-1.5 text-xs text-muted-foreground">
                      {left < 0
                        ? `venceu há ${formatElapsed(-left)}`
                        : `restam ${formatElapsed(left)}${overdue ? ` · ${fmtNumber(overdue)} vencido(s)` : ""}`}
                    </span>
                  </span>
                ) : (
                  <span className="shrink-0 text-xs text-muted-foreground">sem urgentes</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
