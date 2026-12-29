import type { Panel, Widget } from "../glpi/widgets";
import type { SessionUser } from "./auth.server";
import { readDoc } from "./db.server";

/**
 * Painéis como vão para quem só visualiza: sem o endereço das fontes JSON informadas direto
 * no gráfico, que contém o token. O servidor continua usando o endereço salvo.
 */
export function panelsForViewer(data: unknown): unknown {
  const panels = (data as { panels?: Panel[] } | null)?.panels;
  if (!Array.isArray(panels)) return data;
  return {
    ...(data as object),
    panels: panels.map((p) => ({
      ...p,
      widgets: (p.widgets ?? []).map((w) => (w.kind === "json" && w.url ? { ...w, url: "" } : w)),
    })),
  };
}

/**
 * Localiza um gráfico salvo que o usuário pode ver (públicos para todos;
 * privados apenas para administradores). Visualizadores só executam SQL/JSON
 * salvos — nunca o texto enviado pelo navegador.
 */
export function findAccessibleWidget(user: SessionUser, panelId: string, widgetId: string): Widget {
  const keys = user.role === "admin" ? ["panels", "panels_private"] : ["panels"];
  for (const k of keys) {
    const panels = readDoc<{ panels: Panel[] }>(k)?.data?.panels ?? [];
    const panel = panels.find((p) => p.id === panelId);
    const widget = panel?.widgets.find((w) => w.id === widgetId);
    if (widget) return widget;
  }
  throw new Error("Gráfico não encontrado ou sem permissão.");
}
