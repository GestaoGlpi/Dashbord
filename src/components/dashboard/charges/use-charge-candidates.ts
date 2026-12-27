import * as React from "react";
import { useChargeConfig } from "@/hooks/use-charges";
import { chargeCandidates, type ChargeCandidate } from "@/lib/glpi/charges";
import type { PriorityRule } from "@/lib/glpi/priority-clients";
import type { Ticket } from "@/lib/glpi/types";

/** Relógio que avança a cada minuto (tempos "parado há" sempre atuais). */
export function useNow(stepMs = 60_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(t);
  }, [stepMs]);
  return now;
}

/** Chamados em aberto que pedem cobrança, entre os informados. */
export function useChargeCandidates(
  tickets: Ticket[],
  priority: PriorityRule | null,
): ChargeCandidate[] {
  const cfg = useChargeConfig();
  const now = useNow();
  return React.useMemo(
    () => chargeCandidates(tickets, cfg, now, priority),
    [tickets, cfg, now, priority],
  );
}
