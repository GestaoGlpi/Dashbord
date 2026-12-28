import * as React from "react";
import { ChevronsLeft, ChevronsRight, LogOut } from "lucide-react";
import { formatElapsed } from "@/lib/glpi/charges";
import { fmtDateTime, fmtNumber } from "@/lib/glpi/metrics";
import type { Dataset } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";

export interface NavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode;
  admin?: boolean;
  /** Contagem em destaque (ex.: chamados críticos). */
  badge?: number;
  badgeTitle?: string;
}

function initials(name: string) {
  return name
    .split(/[\s@.]+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

type StatusTone = "ok" | "warn" | "off";

/** Situação da origem dos chamados em uma linha (detalhes no título). */
export function sourceStatus(
  dataset: Pick<Dataset, "source" | "syncedAt" | "tickets">,
  refreshError: string | null,
  now = Date.now(),
): { tone: StatusTone; label: string; title: string } {
  const count = `${fmtNumber(dataset.tickets.length)} chamados`;
  const sync = dataset.syncedAt ? ` · sincronizado em ${fmtDateTime(dataset.syncedAt)}` : "";
  if (dataset.source === "none")
    return {
      tone: "off",
      label: "Sem chamados",
      title: "Nenhum chamado carregado (as fontes JSON não dependem disto)",
    };
  if (refreshError)
    return { tone: "warn", label: `Sem conexão · ${count}`, title: `${refreshError}${sync}` };
  if (dataset.source === "csv")
    return { tone: "off", label: `CSV · ${count}`, title: `Importação CSV${sync}` };
  const hours = dataset.syncedAt ? (now - new Date(dataset.syncedAt).getTime()) / 3_600_000 : null;
  const origin = dataset.source === "glpi-sql" ? "Banco do GLPI" : "API do GLPI";
  if (hours != null && hours > 24)
    return {
      tone: "warn",
      label: `GLPI · há ${formatElapsed(hours)}`,
      title: `${origin} · ${count}${sync}`,
    };
  return {
    tone: "ok",
    label: `GLPI conectado · ${fmtNumber(dataset.tickets.length)}`,
    title: `${origin} · ${count}${sync}`,
  };
}

const DOT: Record<StatusTone, string> = {
  ok: "bg-[var(--sidebar-accent)]",
  warn: "bg-amber-400",
  off: "bg-white/30",
};

export function AppSidebar<T extends string>({
  items,
  active,
  onSelect,
  collapsed,
  onToggleCollapsed,
  dataset,
  refreshError,
  user,
  isAdmin,
  onLogout,
}: {
  items: NavItem<T>[];
  active: T;
  onSelect: (id: T) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  dataset: Dataset;
  refreshError: string | null;
  user: { label: string };
  isAdmin: boolean;
  onLogout: () => void;
}) {
  const status = sourceStatus(dataset, refreshError);
  const iconBtn =
    "rounded-md p-1.5 text-sidebar-muted transition-colors hover:bg-white/10 hover:text-white";
  return (
    <nav
      aria-label="Navegação principal"
      className="flex h-full flex-col gap-0.5 bg-sidebar p-3 text-sidebar-foreground"
    >
      <div className={cn("mb-5 flex items-center gap-2.5 px-2 pt-1", collapsed && "px-0")}>
        <img
          src="/favicon.svg"
          alt=""
          className={cn("h-8 w-8 shrink-0 rounded-lg", collapsed && "mx-auto")}
        />
        {!collapsed && (
          <div className="leading-tight">
            <div className="font-display text-base font-bold text-white">PontesTur</div>
            <div className="text-[11px] text-sidebar-muted">Painel Executivo GLPI</div>
          </div>
        )}
      </div>

      {items.map((t, i) => {
        const on = active === t.id;
        const startsAdmin = !!t.admin && !items[i - 1]?.admin;
        return (
          <React.Fragment key={t.id}>
            {startsAdmin && <div className="mx-2 my-2.5 h-px bg-white/10" role="separator" />}
            <button
              onClick={() => onSelect(t.id)}
              title={collapsed ? t.label : undefined}
              aria-label={collapsed ? t.label : undefined}
              aria-current={on ? "page" : undefined}
              className={cn(
                "relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4",
                collapsed && "justify-center px-0",
                on
                  ? "bg-[var(--sidebar-active)] font-medium text-white"
                  : "text-sidebar-foreground/75 hover:bg-white/5 hover:text-white",
              )}
            >
              <span className={cn(on && "text-[var(--sidebar-accent)]")}>{t.icon}</span>
              {!collapsed && t.label}
              {!!t.badge && (
                <span
                  className={cn(
                    "num rounded-full bg-[#dc2626] px-1.5 text-[10px] font-semibold leading-4 text-white",
                    collapsed ? "absolute right-0 top-0" : "ml-auto",
                  )}
                  title={t.badgeTitle}
                >
                  {t.badge}
                </span>
              )}
            </button>
          </React.Fragment>
        );
      })}

      <div className="mt-auto space-y-1 border-t border-white/10 pt-2">
        <div
          className={cn(
            "flex h-7 items-center gap-2 px-2.5 text-xs text-sidebar-muted",
            collapsed && "justify-center px-0",
          )}
          title={status.title}
        >
          <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[status.tone])} />
          <span className={cn("num truncate", collapsed && "sr-only")}>{status.label}</span>
        </div>
        <div className={cn("flex items-center gap-2.5 px-1.5 py-1", collapsed && "flex-col px-0")}>
          <div
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold text-white"
            title={collapsed ? user.label : undefined}
          >
            {initials(user.label)}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium text-white">{user.label}</div>
              <div className="text-[11px] text-sidebar-muted">
                {isAdmin ? "Administrador" : "Visualizador"}
              </div>
            </div>
          )}
          <button onClick={onLogout} title="Sair" aria-label="Sair" className={iconBtn}>
            <LogOut className="h-4 w-4" />
          </button>
          <button
            onClick={onToggleCollapsed}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
            aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
            className={cn(iconBtn, "hidden lg:block")}
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <ChevronsLeft className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </nav>
  );
}
