import * as React from "react";
import { TriangleAlert, WifiOff, X } from "lucide-react";
import { BrandMark } from "@/components/dashboard/Brand";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { dataStatus, type RefreshError } from "@/lib/glpi/freshness";
import type { Dataset } from "@/lib/glpi/types";

/** Com a atualização automática desligada, a TV ainda se atualiza neste intervalo. */
const TV_REFRESH_SECONDS = 300;

/** Barra do Modo TV. A contagem fica aqui para não redesenhar os painéis a cada segundo. */
export function TvHeader({
  periodLabel,
  intervalSec,
  refreshing,
  refresh,
  lastError,
  dataset,
  onExit,
}: {
  periodLabel: string;
  /** Intervalo escolhido no cabeçalho, em segundos (0 = desligado: a TV usa 5 min). */
  intervalSec: number;
  refreshing: boolean;
  refresh: (silent?: boolean) => Promise<void>;
  lastError: RefreshError | null;
  dataset: Pick<Dataset, "source" | "syncedAt">;
  onExit: () => void;
}) {
  const total = intervalSec || TV_REFRESH_SECONDS;
  const [countdown, setCountdown] = React.useState(total);
  React.useEffect(() => {
    let left = total;
    setCountdown(left);
    const t = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        left = total;
        void refresh(true);
      }
      setCountdown(left);
    }, 1000);
    return () => clearInterval(t);
  }, [refresh, total]);

  // a contagem redesenha a barra a cada segundo: os avisos ficam sempre em dia
  const status = dataStatus(dataset, lastError);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b bg-card/80 px-8 py-4 backdrop-blur">
      <BrandMark subtitle={`Modo TV · ${periodLabel}`} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <div className="num text-xs" role="status">
          {status.tone === "warn" ? (
            <span
              className="inline-flex items-center gap-1 text-warning"
              title={lastError?.message}
            >
              {lastError?.offline ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <TriangleAlert className="h-3 w-3" />
              )}{" "}
              {status.text}
            </span>
          ) : (
            status.text
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="relative h-10 w-10">
            <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
              <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--border)" strokeWidth="3" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                stroke="var(--brand)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${(countdown / total) * 97.4} 97.4`}
                className="transition-all duration-1000"
              />
            </svg>
            {refreshing && <Spinner className="absolute inset-0 m-auto" />}
          </div>
          <span className="num">
            Atualiza em {Math.floor(countdown / 60)}:{String(countdown % 60).padStart(2, "0")}
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={onExit}>
          <X /> Sair (Esc)
        </Button>
      </div>
    </div>
  );
}
