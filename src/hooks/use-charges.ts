import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DEFAULT_CHARGE_CONFIG, type ChargeConfig, type ChargeRecord } from "@/lib/glpi/charges";
import { getChargeChannelsFn, listChargesFn } from "@/lib/glpi/charges.functions";
import { useWorkspaceDoc } from "./use-workspace";

export const CHARGES_QUERY_KEY = ["charges"] as const;

/** Regras e modelos de cobrança (Configurações → Avisos). */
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

/** Canais do Slack e do Teams para cobranças (os links só vão para administradores). */
export function useChargeChannels() {
  const get = useServerFn(getChargeChannelsFn);
  return useQuery({ queryKey: ["charges", "channels"], queryFn: () => get(), staleTime: 60_000 });
}
