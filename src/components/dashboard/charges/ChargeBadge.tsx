import { AlertTriangle, BellRing, Clock3, Siren } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  CHANNEL_LABELS,
  chargeStatus,
  type ChargeAssessment,
  type ChargeConfig,
  type ChargeLevel,
  type ChargeRecord,
} from "@/lib/glpi/charges";
import { cn } from "@/lib/utils";

export const LEVEL_LABEL: Record<ChargeLevel, string> = {
  ok: "Em dia",
  attention: "Atenção",
  critical: "Crítico",
};

/** Faixa lateral (vermelha/amarela) e fundo suave da linha conforme o nível. */
export function levelBorder(level: ChargeLevel): string {
  // sombra interna: funciona em linhas de tabela (<tr>) e em listas
  return level === "critical"
    ? "shadow-[inset_4px_0_0_var(--danger)] bg-danger-soft/30"
    : level === "attention"
      ? "shadow-[inset_4px_0_0_var(--warning)] bg-warning-soft/30"
      : "";
}

/** Selo amarelo (atenção) ou vermelho (crítico), com os motivos no título. */
export function ChargeLevelBadge({
  assessment,
  className,
}: {
  assessment: ChargeAssessment;
  className?: string;
}) {
  if (assessment.level === "ok") return null;
  const critical = assessment.level === "critical";
  return (
    <Badge
      variant={critical ? "danger" : "warning"}
      className={cn("whitespace-nowrap", className)}
      title={assessment.reasons.map((r) => r.text).join("\n")}
    >
      {critical ? <Siren className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {assessment.urgent ? "Urgente" : LEVEL_LABEL[assessment.level]}
    </Badge>
  );
}

/** "Última cobrança há 2h" (destacado enquanto estiver no intervalo mínimo). */
export function LastChargeLabel({
  record,
  cfg,
  className,
}: {
  record: ChargeRecord | undefined;
  cfg: ChargeConfig;
  className?: string;
}) {
  const st = chargeStatus(record, cfg);
  if (!st || !record) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px]",
        st.recent ? "font-medium text-brand" : "text-muted-foreground",
        className,
      )}
      title={`Por ${record.by} · ${CHANNEL_LABELS[record.channel]} · ${record.count} cobrança(s) nos últimos 30 dias`}
    >
      {st.recent ? <BellRing className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
      {st.label}
      {record.count > 1 && ` (${record.count}x)`}
    </span>
  );
}
