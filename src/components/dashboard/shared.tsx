import * as React from "react";
import { ArrowDownRight, ArrowUpRight, CalendarClock, Minus } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Sparkline } from "@/components/ui/sparkline";
import type { PriorityRule } from "@/lib/glpi/priority-clients";
import type { CurrentUser } from "@/lib/access";
import type { GroupBy } from "@/lib/glpi/widgets";
import type { FilterValues } from "@/lib/glpi/json-source";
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

/** Abas do painel. */
export type TabId =
  | "overview"
  | "panels"
  | "query"
  | "queries"
  | "charges"
  | "compare"
  | "technician"
  | "settings"
  | "users"
  | "activity";

/** Partes da tela de Configurações. */
export type SettingsSection = "dados" | "painel" | "avisos" | "sistema";

/** Lista da tela atual, oferecida no "CSV" do menu do topo. */
export interface ScreenCsv {
  /** Ex.: "das cobranças". */
  label: string;
  /** Sem linhas para baixar. */
  empty: boolean;
  run: () => void;
}

export interface DashboardContextValue {
  user: CurrentUser;
  isAdmin: boolean;
  dataset: Dataset;
  isSharedDataset: boolean;
  /** Chamados após período e filtros gerais. */
  tickets: Ticket[];
  /** Chamados de qualquer período, com os demais filtros (equipe, técnico, categoria, cliente). */
  scopedTickets: Ticket[];
  /** Todos os chamados do conjunto (sem filtros). */
  allTickets: Ticket[];
  filters: DashboardFilters;
  periodLabel: string;
  referenceDate: string;
  glpiBaseUrl: string;
  tvMode: boolean;
  /** Clientes prioritários em vigor (null = nenhum). */
  priority: PriorityRule | null;
  options: {
    teams: string[];
    categories: string[];
    clients: string[];
    technicians: string[];
    priorities: string[];
    types: string[];
    locations: string[];
  };
  /** Variáveis de filtro para SQL/JSON ({inicio}, {fim}, {equipe}, {tecnico}, {categoria}, {cliente}). */
  params: DashboardParams;
  crossFilters: CrossFilter[];
  addCrossFilter: (f: CrossFilter) => void;
  removeCrossFilter: (index: number) => void;
  clearCrossFilters: () => void;
  /** Uma fonte JSON informa equipes, técnicos etc. que os filtros do topo podem oferecer. */
  registerFilterValues: (v: FilterValues) => void;
  registerCsv: (csv: ScreenCsv | null) => void;
  goTo: (tab: TabId, opts?: { settings?: SettingsSection }) => void;
  settingsSection: SettingsSection;
  /** Painel aberto em Meus Painéis. */
  panelId: string | null;
  setPanelId: (id: string | null) => void;
  /** Técnico da página "por técnico". */
  technician: string | null;
  openTechnician: (name: string) => void;
  /** Técnicos com chamados carregados: nome normalizado → nome. */
  knownTechnicians: Map<string, string>;
}

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

export const DashboardProvider = DashboardContext.Provider;

export function useDashboard(): DashboardContextValue {
  const ctx = React.useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard fora do DashboardProvider");
  return ctx;
}

/** Faz o "CSV" do menu do topo baixar a lista desta tela, como ela está. */
export function useScreenCsv(label: string, rows: number, run: () => void) {
  const { registerCsv } = useDashboard();
  const latest = React.useRef(run);
  React.useEffect(() => {
    latest.current = run;
  });
  const empty = rows === 0;
  React.useEffect(() => {
    registerCsv({ label, empty, run: () => latest.current() });
    return () => registerCsv(null);
  }, [registerCsv, label, empty]);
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
const TONE_COLOR: Record<Tone, string> = {
  default: "var(--neutral)",
  success: "var(--success)",
  danger: "var(--danger)",
  warning: "var(--warning)",
};

/** Dentro do SLA: verde quando saudável; âmbar e vermelho quando não está. */
export function slaTone(pct: number | null): Tone {
  if (pct == null) return "default";
  return pct >= 85 ? "success" : pct >= 70 ? "warning" : "danger";
}

export interface KpiDelta {
  /** Variação já formatada (ex.: "+4,2%"). */
  label: string;
  direction: "up" | "down" | "flat";
  /** true = a direção é boa (verde). */
  good: boolean | null;
}

/** Indicadores calculados na tela contam horas corridas; os painéis prontos seguem a regra escolhida. */
export function ClockNote({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      Tempos em horas corridas. Nos painéis prontos, a conta usada aparece abaixo de cada tabela.
    </p>
  );
}

/** Período em andamento: com quais dias ele foi comparado. */
export function PartialNote({ text, className }: { text: string | null; className?: string }) {
  if (!text) return null;
  return (
    <p className={cn("mb-1.5 flex items-start gap-1 text-xs text-muted-foreground", className)}>
      <CalendarClock className="mt-0.5 h-3 w-3 shrink-0" />
      {text}
    </p>
  );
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
  const hasTrend = !!trend && trend.filter((v) => v != null).length > 1;
  const DeltaIcon =
    delta?.direction === "up" ? ArrowUpRight : delta?.direction === "down" ? ArrowDownRight : Minus;
  return (
    <Comp
      onClick={onClick}
      className={cn(
        "surface print-avoid-break flex flex-col text-left",
        large ? "gap-3 p-6" : "gap-1.5 px-4 py-3.5",
        onClick &&
          "lift cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
      )}
      title={onClick ? "Ver os chamados" : undefined}
    >
      <div className="flex items-center gap-1.5 text-muted-foreground">
        {icon && (
          <span
            className={cn(
              "shrink-0",
              large ? "[&_svg]:h-5 [&_svg]:w-5" : "[&_svg]:h-3.5 [&_svg]:w-3.5",
              tone !== "default" && TONE_TEXT[tone],
            )}
          >
            {icon}
          </span>
        )}
        <span className={cn("truncate font-medium", large ? "text-base" : "text-[13px]")}>
          {label}
        </span>
      </div>
      <div className="flex min-w-0 items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className={cn(
              "num whitespace-nowrap font-display font-semibold leading-none",
              large ? "text-5xl" : "text-[1.75rem]",
              TONE_TEXT[tone],
            )}
          >
            {amount !== undefined && format ? (
              <AnimatedNumber value={amount} format={format} />
            ) : (
              value
            )}
          </span>
          {delta && (
            <span
              className={cn(
                "num inline-flex items-center gap-0.5 font-medium",
                large ? "text-base" : "text-xs",
                delta.good == null
                  ? "text-muted-foreground"
                  : delta.good
                    ? "text-success"
                    : "text-danger",
              )}
              title="Variação em relação ao período anterior"
            >
              <DeltaIcon className="h-3 w-3" />
              {delta.label}
            </span>
          )}
        </div>
        {hasTrend && !large && (
          <div className="hidden w-16 shrink-0 sm:block">
            <Sparkline values={trend!} color={TONE_COLOR[tone]} height={22} />
          </div>
        )}
      </div>
      {hasTrend && large && <Sparkline values={trend!} color={TONE_COLOR[tone]} height={36} />}
      {hint && <div className="min-w-0 truncate text-xs text-muted-foreground">{hint}</div>}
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
  fit,
  children,
  className,
}: {
  height: number;
  /** Segue o conteúdo: em tabelas a altura vira o máximo; "grow" cresce sem corte (indicadores). */
  fit?: boolean | "grow";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      style={fit === "grow" ? undefined : fit ? { maxHeight: height } : { height }}
      className={cn("relative w-full", className)}
    >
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
  borderRadius: 8,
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

/** Nome da série na cor do texto; a cor fica só no marcador ao lado. */
export const legendText = (value: unknown) => (
  <span style={{ color: "var(--muted-foreground)" }}>{String(value)}</span>
);
export const legendProps = {
  // mesma ordem das séries (o padrão é alfabético)
  itemSorter: null,
  iconType: "circle",
  iconSize: 8,
  wrapperStyle: { fontSize: 12 },
} as const;
