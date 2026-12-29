import * as React from "react";
import { X } from "lucide-react";
import { BrandMark } from "@/components/dashboard/Brand";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";

const TV_REFRESH_SECONDS = 300;

/** Barra do Modo TV. A contagem fica aqui para não redesenhar os painéis a cada segundo. */
export function TvHeader({
  periodLabel,
  refreshing,
  refresh,
  onExit,
}: {
  periodLabel: string;
  refreshing: boolean;
  refresh: (silent?: boolean) => Promise<void>;
  onExit: () => void;
}) {
  const [countdown, setCountdown] = React.useState(TV_REFRESH_SECONDS);
  React.useEffect(() => {
    let left = TV_REFRESH_SECONDS;
    const t = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        left = TV_REFRESH_SECONDS;
        void refresh(true);
      }
      setCountdown(left);
    }, 1000);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <div className="flex items-center justify-between border-b bg-card/80 px-8 py-4 backdrop-blur">
      <BrandMark subtitle={`Modo TV · ${periodLabel}`} />
      <div className="flex items-center gap-5 text-sm text-muted-foreground">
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
                strokeDasharray={`${(countdown / TV_REFRESH_SECONDS) * 97.4} 97.4`}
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
