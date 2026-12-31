import * as React from "react";
import {
  Check,
  ChevronDown,
  PauseCircle,
  RefreshCw,
  Timer,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import {
  AUTO_REFRESH_OPTIONS,
  autoRefreshLabel,
  type RefreshState,
} from "@/hooks/use-dashboard-refresh";
import { useNow } from "@/hooks/use-now";
import { dataStatus } from "@/lib/glpi/freshness";
import type { Dataset } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";

const fmtCountdown = (sec: number) =>
  sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : `${sec}s`;

/** Segundos até `target`, atualizado a cada segundo (só este componente re-renderiza). */
function useSecondsUntil(target: number | null) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (target == null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target]);
  return target == null ? null : Math.max(0, Math.ceil((target - now) / 1000));
}

/**
 * Cabeçalho: "Sincronizar", escolha do intervalo automático e situação
 * ("Dados do GLPI de 16:45 · próxima em 0:42", carregando, pausado, atrasado ou com falha).
 */
export function AutoRefreshControl({
  dataset,
  state,
  intervalSec,
  onIntervalChange,
}: {
  dataset: Pick<Dataset, "source" | "syncedAt">;
  state: RefreshState;
  intervalSec: number;
  onIntervalChange: (sec: number) => void;
}) {
  const { refresh, refreshing, lastError, nextAt, paused } = state;
  const left = useSecondsUntil(nextAt);
  const now = useNow();
  const data = dataStatus(dataset, lastError, Math.max(now, Date.now()));
  const next =
    left == null ? null : `${lastError ? "nova tentativa" : "próxima"} em ${fmtCountdown(left)}`;

  let status: React.ReactNode;
  if (refreshing) status = <span className="text-muted-foreground">Atualizando…</span>;
  else if (data.tone === "warn")
    status = (
      <span className="inline-flex items-center gap-1 text-warning" title={lastError?.message}>
        {lastError?.offline ? (
          <WifiOff className="h-3 w-3" />
        ) : (
          <TriangleAlert className="h-3 w-3" />
        )}{" "}
        {data.text}
      </span>
    );
  else if (intervalSec && paused)
    status = (
      <span className="inline-flex items-center gap-1 text-muted-foreground">
        <PauseCircle className="h-3 w-3" /> Pausado (aba em segundo plano)
      </span>
    );
  else
    status = (
      <span className="text-muted-foreground">
        {data.text}
        {next && ` · ${next}`}
      </span>
    );

  return (
    <div className="flex items-center gap-1.5">
      <div className="num hidden max-w-[260px] truncate text-right text-xs lg:block">{status}</div>
      {/* leitores de tela: só a mudança de situação, sem a contagem */}
      <span className="sr-only" role="status">
        {data.tone === "warn" ? data.text : ""}
      </span>
      <div className="flex items-center overflow-hidden rounded-lg border bg-card">
        <Button
          variant="ghost"
          size="sm"
          className="h-[30px] rounded-none text-foreground"
          onClick={() => void refresh()}
          disabled={refreshing}
          title="Sincronizar agora"
          aria-label="Sincronizar agora"
        >
          <RefreshCw className={cn(refreshing && "animate-spin")} />
          <span className="hidden xl:inline">Sincronizar</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "h-[30px] gap-1 rounded-none border-l px-2",
                intervalSec > 0 && "text-brand",
                data.tone === "warn" && "text-warning",
              )}
              title={`Atualização automática: ${autoRefreshLabel(intervalSec)}`}
            >
              <span className="num text-xs">
                {intervalSec ? (
                  autoRefreshLabel(intervalSec)
                ) : (
                  <Timer aria-label="Atualização automática" />
                )}
              </span>
              <ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel>Atualização automática</DropdownMenuLabel>
            {AUTO_REFRESH_OPTIONS.map((sec) => (
              <DropdownMenuItem key={sec} onSelect={() => onIntervalChange(sec)}>
                <Check className={cn(sec !== intervalSec && "invisible")} />
                {sec ? `A cada ${autoRefreshLabel(sec)}` : "Desligado"}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
              {status}
              {data.tone === "warn" && next && <div className="mt-1">{next}</div>}
              <div className="mt-1">
                Pausa com a aba em segundo plano. Filtros e rolagem são mantidos.
              </div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
