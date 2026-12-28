import * as React from "react";
import { createPortal } from "react-dom";
import { Filter, ListTree } from "lucide-react";
import { GROUP_BY_LABELS, type GroupBy } from "@/lib/glpi/widgets";
import type { Ticket } from "@/lib/glpi/types";
import { useDashboard } from "./shared";
import { useTicketDetails } from "./TicketDetails";
import { plural } from "@/lib/utils";

export interface ChartActionTarget {
  title: string;
  description?: string;
  /** Rótulo exibido do item clicado. */
  label: string;
  /** Valor bruto do agrupamento (para filtro cruzado). */
  key: string;
  groupBy: GroupBy;
  tickets: Ticket[];
}

type Opener = (t: ChartActionTarget) => void;
const Ctx = React.createContext<Opener>(() => undefined);

/** Abre o menu "Ver chamados / Filtrar painel por este item" na posição do clique. */
export function useChartActions() {
  return React.useContext(Ctx);
}

export function ChartActionsProvider({ children }: { children: React.ReactNode }) {
  const { addCrossFilter, crossFilters, filters, tvMode } = useDashboard();
  const openDetails = useTicketDetails();
  const pointer = React.useRef({ x: 0, y: 0 });
  const [state, setState] = React.useState<(ChartActionTarget & { x: number; y: number }) | null>(
    null,
  );
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const onDown = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setState(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setState(null);
    const onScroll = () => setState(null);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  const open = React.useCallback<Opener>(
    (t) => {
      // Sem agrupamento ou em Modo TV: vai direto ao detalhamento
      if (t.groupBy === "none" || tvMode) {
        openDetails({ title: t.title, description: t.description, tickets: t.tickets });
        return;
      }
      const x = Math.min(pointer.current.x, window.innerWidth - 260);
      const y = Math.min(pointer.current.y, window.innerHeight - 140);
      setState({ ...t, x, y });
    },
    [openDetails, tvMode],
  );

  const alreadyFiltered =
    state &&
    (crossFilters.some((f) => f.field === state.groupBy && f.value === state.key) ||
      (filters as unknown as Record<string, unknown>)[state.groupBy] === state.key);

  return (
    <Ctx.Provider value={open}>
      {children}
      {state &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{ left: state.x + 6, top: state.y + 6 }}
            className="fixed z-[60] w-64 rounded-xl border bg-card p-1.5 text-sm shadow-hover animate-scale-in"
            role="menu"
          >
            <div className="truncate px-2.5 pb-1.5 pt-1 text-xs text-muted-foreground">
              {GROUP_BY_LABELS[state.groupBy]}: <b className="text-foreground">{state.label}</b>
            </div>
            <button
              role="menuitem"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-brand-soft hover:text-brand"
              onClick={() => {
                openDetails({
                  title: state.title,
                  description: state.description,
                  tickets: state.tickets,
                });
                setState(null);
              }}
            >
              <ListTree className="h-4 w-4" /> Ver {plural(state.tickets.length, "chamado")}
            </button>
            <button
              role="menuitem"
              disabled={!!alreadyFiltered}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-brand-soft hover:text-brand disabled:opacity-40"
              onClick={() => {
                addCrossFilter({
                  field: state.groupBy as Exclude<GroupBy, "none">,
                  value: state.key,
                  label: state.label,
                });
                setState(null);
              }}
            >
              <Filter className="h-4 w-4" />{" "}
              {alreadyFiltered ? "Filtro já aplicado" : "Filtrar painel por este item"}
            </button>
          </div>,
          document.body,
        )}
    </Ctx.Provider>
  );
}
