import { z } from "zod";

/** Abas que podem ser guardadas em uma visão. */
export const VIEW_TABS = ["overview", "panels", "query", "charges", "compare"] as const;
export type ViewTab = (typeof VIEW_TABS)[number];

export const savedViewSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().trim().min(1, "Informe o nome da visão.").max(60),
  tab: z.enum(VIEW_TABS),
  /** Painel aberto em Meus Painéis. */
  panelId: z.string().max(100).nullable(),
  /** Filtros no formato de filter-storage (atalhos de meses acompanham o calendário). */
  filters: z.string().max(4000),
});
export type SavedView = z.infer<typeof savedViewSchema>;

export const MAX_VIEWS = 50;

/** A visão corresponde ao que está na tela? */
export function sameView(v: SavedView, cur: Pick<SavedView, "tab" | "panelId" | "filters">) {
  return (
    v.tab === cur.tab &&
    v.filters === cur.filters &&
    (v.tab !== "panels" || v.panelId === cur.panelId)
  );
}
