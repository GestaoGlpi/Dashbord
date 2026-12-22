import * as React from "react";
import { Check, ChevronDown, PauseCircle, RefreshCw, Timer, WifiOff } from "lucide-react";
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
import { cn } from "@/lib/utils";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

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
 * Cabeçalho: "Atualizar agora", escolha do intervalo automático e situação
 * ("Atualizado às 16:45:12 · próxima em 0:42", carregando, pausado ou sem conexão).
 */
export function AutoRefreshControl({
  state,
  intervalSec,
  onIntervalChange,
}: {
  state: RefreshState;
  intervalSec: number;
  onIntervalChange: (sec: number) => void;
}) {
  const { refresh, refreshing, lastUpdatedAt, lastError, nextAt, paused } = state;
  const left = useSecondsUntil(nextAt);

  let status: React.ReactNode;
  if (refreshing) status = <span className="text-muted-foreground">Atualizando…</span>;
  else if (lastError)
    status = (
      <span className="inline-flex items-center gap-1 text-warning" title={lastError}>
        <WifiOff className="h-3 w-3" /> Sem conexão
        {left != null
          ? ` · nova tentativa em ${fmtCountdown(left)}`
          : " · dados anteriores mantidos"}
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
        {lastUpdatedAt ? `Atualizado às ${fmtTime(lastUpdatedAt)}` : "Dados carregados"}
        {left != null && ` · próxima em ${fmtCountdown(left)}`}
      </span>
    );

  return (
    <div className="flex items-center gap-1.5">
      <div
        className="hidden max-w-[230px] truncate text-right text-[11px] leading-tight lg:block"
        aria-live="polite"
      >
        {status}
      </div>
      <div className="flex items-center rounded-lg border bg-card shadow-xs">
        <Button
          variant="ghost"
          size="sm"
          className="rounded-r-none"
          onClick={() => void refresh()}
          disabled={refreshing}
          title="Atualizar agora"
        >
          <RefreshCw className={cn(refreshing && "animate-spin")} />
          <span className="hidden xl:inline">Atualizar</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "relative rounded-l-none border-l px-2",
                intervalSec > 0 && "text-brand",
                lastError && "text-warning",
              )}
              title={`Atualização automática: ${autoRefreshLabel(intervalSec)}`}
            >
              <Timer />
              <span className="num text-xs">
                {intervalSec ? autoRefreshLabel(intervalSec) : "Auto"}
              </span>
              <ChevronDown className="opacity-60" />
              {intervalSec > 0 && !paused && !lastError && (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-success" />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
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
