import logo from "@/assets/logo-pontestur.svg";
import { cn } from "@/lib/utils";

export function BrandMark({
  className,
  subtitle = "Painel Executivo GLPI",
}: {
  className?: string;
  subtitle?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <img src={logo} alt="PontesTur" className="h-9 w-9 rounded-lg" />
      <div className="leading-tight">
        <div className="font-display text-lg font-bold tracking-tight text-brand">PontesTur</div>
        <div className="text-xs text-muted-foreground">{subtitle}</div>
      </div>
    </div>
  );
}
