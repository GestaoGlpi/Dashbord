import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DEFAULT_CHARGE_CONFIG, type ChargeConfig, type ChargeRecord } from "@/lib/glpi/charges";
import { getChargeWebhookFn, listChargesFn } from "@/lib/glpi/charges.functions";
import { useWorkspaceDoc } from "./use-workspace";

export const CHARGES_QUERY_KEY = ["charges"] as const;

/** Regras e modelos de cobrança (Configurações → Cobrança de chamados). */
export function useChargeConfig(): ChargeConfig {
  const doc = useWorkspaceDoc<Partial<ChargeConfig>>("charge_config");
  return useMemo(() => ({ ...DEFAULT_CHARGE_CONFIG, ...(doc.data?.data ?? {}) }), [doc.data]);
}

/** Última cobrança de cada chamado (atualizada com o painel). */
export function useChargeRecords() {
  const list = useServerFn(listChargesFn);
  const q = useQuery({
    queryKey: CHARGES_QUERY_KEY,
    queryFn: () => list(),
    staleTime: 30_000,
  });
  const byTicket = useMemo(() => {
    const m = new Map<number, ChargeRecord>();
    for (const r of q.data ?? []) m.set(r.ticketId, r);
    return m;
  }, [q.data]);
  return { byTicket, isLoading: q.isLoading };
}

/** Canal do Teams/Slack para cobranças (a URL só é devolvida a administradores). */
export function useChargeWebhook() {
  const get = useServerFn(getChargeWebhookFn);
  return useQuery({ queryKey: ["charges", "webhook"], queryFn: () => get(), staleTime: 60_000 });
}
