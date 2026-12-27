import * as React from "react";
import { toast } from "sonner";
import { isOpen } from "@/lib/glpi/charges";
import { isPriorityClient } from "@/lib/glpi/priority-clients";
import { useDashboard } from "../shared";
import { useTicketDetails } from "../TicketDetails";

const RECENT_MS = 24 * 3_600_000;

/** Avisa na tela quando uma atualização traz um chamado novo de cliente prioritário. */
export function PriorityWatcher() {
  const { allTickets, priority } = useDashboard();
  const openDetails = useTicketDetails();
  const known = React.useRef<Set<number> | null>(null);
  React.useEffect(() => {
    if (!allTickets.length) return;
    const before = known.current;
    known.current = new Set(allTickets.map((t) => t.id));
    // a primeira carga não é novidade; ao trocar de origem, só o que abriu há pouco
    if (!before) return;
    const since = Date.now() - RECENT_MS;
    const fresh = allTickets.filter(
      (t) =>
        !before.has(t.id) &&
        isOpen(t) &&
        isPriorityClient(t, priority) &&
        new Date(t.openedAt).getTime() >= since,
    );
    if (!fresh.length) return;
    const one = fresh.length === 1 ? fresh[0] : null;
    toast.error(
      one
        ? `Urgente: ${one.client} abriu o chamado #${one.id}`
        : `Urgente: ${fresh.length} chamados novos de clientes prioritários`,
      {
        description: one?.title,
        duration: 30_000,
        // no alto: embaixo ficaria atrás do aviso "Dados atualizados"
        position: "top-center",
        action: {
          label: "Ver",
          onClick: () => openDetails({ title: "Chamados urgentes", tickets: fresh }),
        },
      },
    );
  }, [allTickets, priority, openDetails]);
  return null;
}
