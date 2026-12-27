import { useMemo } from "react";
import {
  DEFAULT_PRIORITY_CLIENTS,
  priorityRule,
  type PriorityClientsConfig,
  type PriorityRule,
} from "@/lib/glpi/priority-clients";
import type { Ticket } from "@/lib/glpi/types";
import { useWorkspaceDoc } from "./use-workspace";

/** Configuração dos clientes prioritários (Configurações → Avisos). */
export function usePriorityClientsConfig(): PriorityClientsConfig {
  const doc = useWorkspaceDoc<Partial<PriorityClientsConfig>>("priority_clients");
  return useMemo(() => ({ ...DEFAULT_PRIORITY_CLIENTS, ...(doc.data?.data ?? {}) }), [doc.data]);
}

/** Regra em vigor, calculada sobre todos os chamados (sem os filtros do topo). */
export function usePriorityRule(allTickets: Ticket[]): PriorityRule | null {
  const cfg = usePriorityClientsConfig();
  return useMemo(() => priorityRule(cfg, allTickets), [cfg, allTickets]);
}
