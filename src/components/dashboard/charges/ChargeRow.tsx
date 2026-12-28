import { ExternalLink, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useChargeConfig, useChargeRecords } from "@/hooks/use-charges";
import {
  chargeStatus,
  formatElapsed,
  ticketStatusLabel,
  type ChargeCandidate,
} from "@/lib/glpi/charges";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import { cn, plural } from "@/lib/utils";
import { useDashboard } from "../shared";
import { ChargeLevelBadge, LastChargeLabel, levelBorder } from "./ChargeBadge";
import { useCharge } from "./ChargeDialog";

/** Linha de um chamado a cobrar, com o motivo, a última cobrança e o botão Cobrar. */
export function ChargeRow({
  candidate: c,
  showTechnician,
  compact,
}: {
  candidate: ChargeCandidate;
  showTechnician?: boolean;
  /** Sem a coluna de tempos (já resumidos no motivo). */
  compact?: boolean;
}) {
  const { glpiBaseUrl } = useDashboard();
  const cfg = useChargeConfig();
  const { byTicket } = useChargeRecords();
  const charge = useCharge();
  const t = c.ticket;
  const url = glpiTicketUrl(glpiBaseUrl, t.id);
  const recent = !!chargeStatus(byTicket.get(t.id), cfg)?.recent;
  return (
    <li
      className={cn(
        "grid items-center gap-x-4 gap-y-1 px-4 py-2.5",
        compact
          ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,230px)_auto]"
          : "md:grid-cols-[minmax(0,1fr)_150px_minmax(0,240px)_auto]",
        levelBorder(c.assessment.level),
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {url ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="num inline-flex items-center gap-1 text-sm text-brand hover:underline"
            >
              #{t.id} <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className="num text-sm">#{t.id}</span>
          )}
          <span className="truncate font-medium" title={t.title}>
            {t.title}
          </span>
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {c.assessment.urgent && <span className="font-medium text-foreground">{t.client}, </span>}
          {showTechnician && `${t.technician}, `}
          {t.category}, {ticketStatusLabel(t).toLowerCase()}
        </div>
      </div>
      {!compact && (
        <div className="text-xs">
          <div>
            Aberto há <b className="num">{formatElapsed(c.assessment.openHours)}</b>
          </div>
          <div className="text-muted-foreground">
            Sem atualização:{" "}
            <span className="num">
              {c.assessment.idleHours == null
                ? "não informado"
                : formatElapsed(c.assessment.idleHours)}
            </span>
          </div>
        </div>
      )}
      <div className="min-w-0 space-y-0.5">
        <ChargeLevelBadge assessment={c.assessment} />
        <div
          className="text-xs leading-snug text-muted-foreground"
          title={c.assessment.reasons.map((r) => r.text).join("\n")}
        >
          <span className="inline-block first-letter:uppercase">
            {c.assessment.reasons[0]?.text}
          </span>
          {c.assessment.reasons.length > 1 &&
            `, e mais ${plural(c.assessment.reasons.length - 1, "motivo")}`}
        </div>
        <LastChargeLabel record={byTicket.get(t.id)} cfg={cfg} />
      </div>
      <Button
        size="sm"
        variant={recent ? "ghost" : "outline"}
        onClick={() => charge({ items: [c] })}
      >
        <Megaphone /> Cobrar
      </Button>
    </li>
  );
}
