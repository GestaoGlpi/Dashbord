import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Sparkline } from "@/components/ui/sparkline";
import type { CurrentUser } from "@/lib/access";
import type { GroupBy } from "@/lib/glpi/widgets";
import type { DashboardParams } from "@/lib/glpi/sql-params";
import type { DashboardFilters, Dataset, Ticket } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";

export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];

/** Filtro cruzado aplicado a partir do clique em um gráfico. */
export interface CrossFilter {
  field: Exclude<GroupBy, "none">;
  value: string;
  label: string;
}

export interface DashboardContextValue {
  user: CurrentUser;
  isAdmin: boolean;
  dataset: Dataset;
  isSharedDataset: boolean;
  /** Chamados após período e filtros gerais. */
  tickets: Ticket[];
  /** Todos os chamados do conjunto (sem filtros). */
  allTickets: Ticket[];
  filters: DashboardFilters;
  periodLabel: string;
  referenceDate: string;
  glpiBaseUrl: string;
  tvMode: boolean;
  options: { teams: string[]; categories: string[]; clients: string[]; technicians: string[] };
  /** Variáveis de filtro para SQL/JSON ({inicio}, {fim}, {equipe}, {cliente}). */
  params: DashboardParams;
  crossFilters: CrossFilter[];
  addCrossFilter: (f: CrossFilter) => void;
  removeCrossFilter: (index: number) => void;
  clearCrossFilters: () => void;
}

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

export const DashboardProvider = DashboardContext.Provider;

export function useDashboard(): DashboardContextValue {
  const ctx = React.useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard fora do DashboardProvider");
  return ctx;
}

export function uniqueSorted(values: (string | null | undefined)[]): string[] {
  return Array.from(new Set(values.filter((v): v is string => !!v))).sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
}

export type Tone = "default" | "success" | "danger" | "warning";

const TONE_TEXT: Record<Tone, string> = {
  default: "text-foreground",
  success: "text-success",
  danger: "text-danger",
  warning: "text-warning",
};
const TONE_CHIP: Record<Tone, string> = {
  default: "bg-brand-soft text-brand",
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
};
const TONE_COLOR: Record<Tone, string> = {
  default: "var(--brand)",
  success: "var(--success)",
  danger: "var(--danger)",
  warning: "var(--warning)",
};

export interface KpiDelta {
  /** Variação já formatada (ex.: "+4,2%"). */
  label: string;
  direction: "up" | "down" | "flat";
  /** true = a direção é boa (verde). */
  good: boolean | null;
}

export function KpiCard({
  label,
  value,
  amount,
  format,
  hint,
  tone = "default",
  icon,
  onClick,
  large,
  trend,
  delta,
}: {
  label: string;
  /** Valor pronto (sem animação). */
  value?: React.ReactNode;
  /** Valor numérico animado (usado com `format`). */
  amount?: number | null;
  format?: (v: number | null) => string;
  hint?: React.ReactNode;
  tone?: Tone;
  icon?: React.ReactNode;
  onClick?: () => void;
  large?: boolean;
  trend?: (number | null)[];
  delta?: KpiDelta | null;
}) {
  const Comp = onClick ? "button" : "div";
  const DeltaIcon =
    delta?.direction === "up" ? ArrowUpRight : delta?.direction === "down" ? ArrowDownRight : Minus;
  return (
    <Comp
      onClick={onClick}
      className={cn(
        "surface print-avoid-break group relative flex flex-col gap-2 overflow-hidden p-4 text-left",
        onClick &&
          "lift cursor-pointer hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
      )}
      title={onClick ? "Clique para ver os chamados" : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {icon && (
          <span
            className={cn(
              "grid h-8 w-8 shrink-0 place-items-center rounded-lg [&_svg]:h-4 [&_svg]:w-4",
              TONE_CHIP[tone],
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div
        className={cn(
          "num font-semibold leading-none",
          large ? "text-5xl md:text-6xl" : "text-[1.7rem]",
          TONE_TEXT[tone],
        )}
      >
        {amount !== undefined && format ? <AnimatedNumber value={amount} format={format} /> : value}
      </div>
      {delta && (
        <span
          className={cn(
            "inline-flex w-fit items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
            delta.good == null
              ? "bg-muted text-muted-foreground"
              : delta.good
                ? "bg-success-soft text-success"
                : "bg-danger-soft text-danger",
          )}
        >
          <DeltaIcon className="h-3 w-3" />
          {delta.label}
        </span>
      )}
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      {trend && trend.length > 1 && (
        <div className="-mx-1 mt-auto pt-1 opacity-80 transition-opacity group-hover:opacity-100">
          <Sparkline values={trend} color={TONE_COLOR[tone]} height={large ? 48 : 32} />
        </div>
      )}
      {onClick && (
        <span className="pointer-events-none absolute bottom-2 right-3 text-[10px] font-medium text-brand opacity-0 transition-opacity group-hover:opacity-100">
          ver chamados →
        </span>
      )}
    </Comp>
  );
}

/** Barra de contexto da aba: o título principal fica no cabeçalho da aplicação. */
export function SectionTitle({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 animate-fade-in">
      <h2 className="sr-only">{title}</h2>
      {description ? (
        <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
      ) : (
        <span />
      )}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Corpo com altura preservada (carregamento, erro e ausência de dados). */
export function ChartBody({
  height,
  children,
  className,
}: {
  height: number;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div style={{ height }} className={cn("relative w-full", className)}>
      {children}
    </div>
  );
}

export function CenterMessage({ children, tone }: { children: React.ReactNode; tone?: "danger" }) {
  return (
    <div
      className={cn(
        "absolute inset-0 flex items-center justify-center p-4 text-center text-sm",
        tone === "danger" ? "text-danger" : "text-muted-foreground",
      )}
    >
      <div>{children}</div>
    </div>
  );
}

export const tooltipStyle: React.CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  color: "var(--foreground)",
  fontSize: 12,
  boxShadow: "var(--shadow-hover)",
  padding: "8px 12px",
};

export function deltaFrom(
  a: number | null,
  b: number | null,
  higherIsBetter: boolean,
  unit: "pct" | "pp" = "pct",
): KpiDelta | null {
  if (a == null || b == null) return null;
  if (unit === "pp") {
    const d = a - b;
    const dir = Math.abs(d) < 0.05 ? "flat" : d > 0 ? "up" : "down";
    return {
      label: `${d > 0 ? "+" : ""}${d.toFixed(1).replace(".", ",")} p.p.`,
      direction: dir,
      good: dir === "flat" ? null : d > 0 === higherIsBetter,
    };
  }
  if (b === 0) return null;
  const p = ((a - b) / Math.abs(b)) * 100;
  const dir = Math.abs(p) < 0.05 ? "flat" : p > 0 ? "up" : "down";
  return {
    label: `${p > 0 ? "+" : ""}${p.toFixed(1).replace(".", ",")}%`,
    direction: dir,
    good: dir === "flat" ? null : p > 0 === higherIsBetter,
  };
}
