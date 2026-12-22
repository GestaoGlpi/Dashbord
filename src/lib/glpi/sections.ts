import type { ChartWidget, SectionWidget, Widget } from "./widgets";

/**
 * Seções do painel: um item "section" na lista de gráficos abre uma seção que vai até a
 * próxima. Painéis antigos, sem seções, continuam iguais (um único grupo sem título).
 */
export interface SectionGroup {
  section: SectionWidget | null;
  items: ChartWidget[];
}

export const isSection = (w: Widget): w is SectionWidget => w.kind === "section";

export function groupSections(widgets: Widget[]): SectionGroup[] {
  const groups: SectionGroup[] = [{ section: null, items: [] }];
  for (const w of widgets) {
    if (isSection(w)) groups.push({ section: w, items: [] });
    else groups[groups.length - 1].items.push(w);
  }
  // o grupo inicial, sem título, só existe quando tem gráficos
  return groups[0].items.length ? groups : groups.slice(1);
}

const flatten = (groups: SectionGroup[]): Widget[] =>
  groups.flatMap((g) => [...(g.section ? [g.section] : []), ...g.items]);

/**
 * Solta um item sobre outro. Uma seção se move com todos os seus gráficos; um gráfico solto
 * sobre o título de uma seção entra no começo dela.
 */
export function moveWidget(widgets: Widget[], dragId: string, targetId: string): Widget[] {
  const dragged = widgets.find((w) => w.id === dragId);
  const target = widgets.find((w) => w.id === targetId);
  if (!dragged || !target || dragId === targetId) return widgets;
  if (isSection(dragged)) {
    const groups = groupSections(widgets);
    const from = groups.findIndex((g) => g.section?.id === dragId);
    const to = groups.findIndex(
      (g) => g.section?.id === targetId || g.items.some((w) => w.id === targetId),
    );
    if (from === to) return widgets;
    const next = [...groups];
    const [block] = next.splice(from, 1);
    // gráficos sem seção ficam sempre no topo
    next.splice(groups[0].section ? to : Math.max(1, to), 0, block);
    return flatten(next);
  }
  const to = widgets.indexOf(target);
  const next = widgets.filter((w) => w.id !== dragId);
  next.splice(isSection(target) ? next.indexOf(target) + 1 : to, 0, dragged);
  return next;
}

/** Move a seção inteira uma posição. */
export function shiftSection(widgets: Widget[], id: string, dir: -1 | 1): Widget[] {
  const sections = widgets.filter(isSection);
  const target = sections[sections.findIndex((s) => s.id === id) + dir];
  return target ? moveWidget(widgets, id, target.id) : widgets;
}

/** Inclui um gráfico no fim da seção indicada (ou no fim do painel). */
export function addToSection(
  widgets: Widget[],
  widget: Widget,
  sectionId: string | null,
): Widget[] {
  if (!sectionId) return [...widgets, widget];
  const start = widgets.findIndex((w) => w.id === sectionId);
  if (start < 0) return [...widgets, widget];
  const rest = widgets.findIndex((w, i) => i > start && isSection(w));
  const at = rest < 0 ? widgets.length : rest;
  return [...widgets.slice(0, at), widget, ...widgets.slice(at)];
}
