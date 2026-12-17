import * as React from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin", className)} />;
}

export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={cn("skeleton", className)} style={style} />;
}

export function Notice({
  variant = "info",
  title,
  children,
  className,
  action,
}: {
  variant?: "info" | "warning" | "danger";
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  const styles = {
    info: "border-brand/20 bg-brand-soft/70",
    warning: "border-warning/30 bg-warning-soft/80",
    danger: "border-danger/30 bg-danger-soft/80",
  }[variant];
  const Icon = variant === "info" ? Info : AlertTriangle;
  const iconBg = {
    info: "bg-brand/10 text-brand",
    warning: "bg-warning/15 text-warning",
    danger: "bg-danger/15 text-danger",
  }[variant];
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border p-3.5 text-sm animate-fade-in",
        styles,
        className,
      )}
    >
      <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", iconBg)}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <div className="font-medium text-foreground">{title}</div>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-input bg-card/50 p-12 text-center animate-fade-in">
      {icon && (
        <div className="relative">
          <div className="absolute inset-0 rounded-2xl bg-brand/20 blur-xl" />
          <div className="relative grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-soft to-card text-brand ring-1 ring-brand/20 [&_svg]:h-8 [&_svg]:w-8">
            {icon}
          </div>
        </div>
      )}
      <div className="font-display text-lg font-semibold">{title}</div>
      {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

/** Seleção múltipla em "pílulas" clicáveis. */
export function MultiCheck({
  options,
  value,
  onChange,
  emptyLabel = "Todos",
}: {
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  emptyLabel?: string;
}) {
  const [q, setQ] = React.useState("");
  const shown = options.filter((o) => !q || o.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="rounded-xl border bg-card p-2 text-sm">
      <div className="mb-1.5 flex items-center gap-2">
        {options.length > 8 && (
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filtrar…"
            className="h-7 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-xs outline-none focus:border-brand"
          />
        )}
        <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">
          {value.length ? `${value.length} selecionado(s)` : emptyLabel}
        </span>
        {value.length > 0 && (
          <button
            type="button"
            className="text-xs text-brand hover:underline"
            onClick={() => onChange([])}
          >
            limpar
          </button>
        )}
      </div>
      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
        {shown.map((o) => {
          const on = value.includes(o);
          return (
            <button
              type="button"
              key={o}
              onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
              className={cn(
                "max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs transition",
                on
                  ? "border-brand bg-brand text-brand-foreground shadow-sm"
                  : "hover:border-brand/50 hover:bg-brand-soft",
              )}
            >
              {o}
            </button>
          );
        })}
        {!shown.length && <div className="text-xs text-muted-foreground">Sem opções.</div>}
      </div>
    </div>
  );
}

/** Controle segmentado (abas compactas). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; icon?: React.ReactNode }[];
  className?: string;
}) {
  return (
    <div
      className={cn("inline-flex rounded-xl border bg-muted/70 p-1 text-sm", className)}
      role="tablist"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-all [&_svg]:h-4 [&_svg]:w-4",
            value === o.value
              ? "bg-card text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
