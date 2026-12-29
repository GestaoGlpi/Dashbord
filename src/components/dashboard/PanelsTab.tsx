import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  BarChart3,
  BarChartHorizontal,
  Braces,
  Columns2,
  Database,
  DatabaseSearch,
  Globe,
  GripVertical,
  Hash,
  LayoutDashboard,
  LineChart as LineIcon,
  Lock,
  Maximize2,
  MoreHorizontal,
  PieChart as PieIcon,
  LayoutTemplate,
  Pencil,
  Plus,
  Rows3,
  Send,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  AreaChart as AreaIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { EmptyState, Notice, Segmented, Spinner } from "@/components/ui/misc";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import { Select } from "@/components/ui/select";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { fmtDateTime } from "@/lib/glpi/metrics";
import { looksLikeSql } from "@/lib/glpi/query";
import {
  getMailStatus,
  sendReportEmail,
  sendReportWebhook,
  webhookKind,
} from "@/lib/glpi/report.functions";
import {
  aggregate,
  formatMetric,
  GROUP_BY_LABELS,
  METRIC_CHART_LABELS,
  METRICS,
  isTimeMetric,
  moveItem,
  newId,
  newMetricWidget,
  newJsonWidget,
  newQueryWidget,
  newSqlWidget,
  WIDGET_TEMPLATES,
  WIDTH_CLASSES,
  WIDTH_LABELS,
  type GroupBy,
  type MetricChartType,
  type MetricId,
  type MetricWidget,
  type Panel,
  type JsonWidget,
  type SqlWidget,
  type ChartWidget,
  type SectionWidget,
  type Widget,
  type WidgetWidth,
} from "@/lib/glpi/widgets";
import { recordActivity } from "@/lib/workspace";
import { readyQuery } from "@/lib/glpi/ready-panels";
import { cn } from "@/lib/utils";
import { addToSection, groupSections, moveWidget, shiftSection } from "@/lib/glpi/sections";
import { SectionDialog, SectionHeader, useClosedSections } from "./panels/PanelSection";
import { HelpHint } from "@/components/ui/help-hint";
import { HeightControl } from "./HeightControl";
import { MetricWidgetView } from "./MetricWidgetView";
import { useDashboard } from "./shared";
import { ReadyPanelsDialog } from "./ReadyPanelsDialog";
import { QueryWidgetEditor, QueryWidgetView } from "./queries/QueryWidget";
import { JsonEditor, JsonWidgetView, SqlEditor, SqlWidgetView } from "./SqlWidget";
import { VisualFilterFields } from "./VisualFilterFields";

interface PanelsDoc {
  panels: Panel[];
}

function usePanels() {
  const { isAdmin } = useDashboard();
  const pub = useWorkspaceDoc<PanelsDoc>("panels");
  const priv = useWorkspaceDoc<PanelsDoc>("panels_private", isAdmin);
  const savePub = useSaveDoc<PanelsDoc>("panels");
  const savePriv = useSaveDoc<PanelsDoc>("panels_private");
  const publicPanels = pub.data?.data?.panels ?? [];
  const privatePanels = isAdmin ? (priv.data?.data?.panels ?? []) : [];

  /** Salva um painel (movendo entre público/privado se a visibilidade mudou). */
  const upsert = async (panel: Panel) => {
    const stamped = { ...panel, updatedAt: new Date().toISOString() };
    const inPub = publicPanels.some((p) => p.id === panel.id);
    const inPriv = privatePanels.some((p) => p.id === panel.id);
    const put = (list: Panel[]) =>
      list.some((p) => p.id === panel.id)
        ? list.map((p) => (p.id === panel.id ? stamped : p))
        : [...list, stamped];
    if (stamped.visibility === "public") {
      await savePub.mutateAsync({ panels: put(publicPanels) });
      if (inPriv)
        await savePriv.mutateAsync({ panels: privatePanels.filter((p) => p.id !== panel.id) });
    } else {
      await savePriv.mutateAsync({ panels: put(privatePanels) });
      if (inPub)
        await savePub.mutateAsync({ panels: publicPanels.filter((p) => p.id !== panel.id) });
    }
  };
  const remove = async (panel: Panel) => {
    if (panel.visibility === "public")
      await savePub.mutateAsync({ panels: publicPanels.filter((p) => p.id !== panel.id) });
    else await savePriv.mutateAsync({ panels: privatePanels.filter((p) => p.id !== panel.id) });
  };
  /** Acrescenta vários painéis de uma vez, todos com a mesma visibilidade. */
  const add = async (list: Panel[]) => {
    if (list[0]?.visibility === "public")
      await savePub.mutateAsync({ panels: [...publicPanels, ...list] });
    else await savePriv.mutateAsync({ panels: [...privatePanels, ...list] });
  };
  return {
    add,
    panels: [...publicPanels, ...privatePanels],
    loading: pub.isLoading || (isAdmin && priv.isLoading),
    upsert,
    remove,
  };
}

export function PanelsTab() {
  const { isAdmin, tvMode, panelId: selectedId, setPanelId: setSelectedId } = useDashboard();
  const { panels, loading, upsert, remove, add } = usePanels();
  const [readyOpen, setReadyOpen] = React.useState(false);
  const [panelDialog, setPanelDialog] = React.useState<Panel | "new" | null>(null);
  const [editing, setEditing] = React.useState<{
    widget: ChartWidget;
    isNew: boolean;
    /** Seção onde o gráfico novo entra (null = fim do painel). */
    sectionId?: string | null;
  } | null>(null);
  const [editingSection, setEditingSection] = React.useState<{
    section: SectionWidget;
    isNew: boolean;
  } | null>(null);
  const [closed, toggleClosed] = useClosedSections();
  const [confirmPanel, setConfirmPanel] = React.useState(false);
  const [confirmWidget, setConfirmWidget] = React.useState<Widget | null>(null);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const [maximized, setMaximized] = React.useState<ChartWidget | null>(null);

  const panel = panels.find((p) => p.id === selectedId) ?? panels[0] ?? null;
  const canEdit = isAdmin && !tvMode;

  const saveWidgets = async (widgets: Widget[]) => {
    if (!panel) return;
    try {
      await upsert({ ...panel, widgets });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    }
  };

  const addSection = () =>
    setEditingSection({ section: { id: newId("s"), kind: "section", title: "" }, isNew: true });
  const endDrag = () => {
    setDragId(null);
    setOverId(null);
  };
  const dropOn = (targetId: string) => {
    if (panel && dragId && dragId !== targetId) {
      const next = moveWidget(panel.widgets, dragId, targetId);
      if (next !== panel.widgets) void saveWidgets(next);
    }
    endDrag();
  };
  const groups = groupSections(panel?.widgets ?? []);
  const sections = groups.filter((g) => g.section);

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-10 text-muted-foreground">
        <Spinner /> Carregando painéis…
      </div>
    );
  }

  return (
    <div>
      {!tvMode && panel && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b">
          <div
            role="tablist"
            aria-label="Painéis"
            className="-mb-px flex min-w-0 max-w-full flex-1 gap-5 overflow-x-auto [scrollbar-width:none]"
          >
            {panels.map((p) => {
              const on = p.id === panel.id;
              return (
                <button
                  key={p.id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setSelectedId(p.id);
                    window.scrollTo(0, 0);
                  }}
                  title={p.visibility === "public" ? "Painel público" : "Painel privado"}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 pt-1.5 text-sm transition-colors",
                    on
                      ? "border-brand font-semibold text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.name}
                  {p.visibility === "private" && <Lock className="h-3 w-3" aria-label="Privado" />}
                </button>
              );
            })}
          </div>
          <div className="no-print flex items-center gap-1 pb-1.5">
            <HelpHint label="Como usar os gráficos">
              Clique nos gráficos para ver os chamados ou filtrar o painel por um item.
              {canEdit &&
                " Arraste os cartões para reorganizar; ao passar o mouse aparecem as opções de cada um. No menu “…” dá para criar seções e agrupar os gráficos por assunto."}
            </HelpHint>
            {canEdit && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing({ widget: newMetricWidget(), isNew: true })}
              >
                <Plus /> Adicionar gráfico
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  title="Opções do painel"
                  aria-label="Opções do painel"
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="max-w-56 truncate">{panel.name}</DropdownMenuLabel>
                {canEdit && (
                  <>
                    <DropdownMenuItem onSelect={addSection}>
                      <Rows3 /> Adicionar seção
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setPanelDialog(panel)}>
                      <Pencil /> Configurar painel
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setReadyOpen(true)}>
                      <LayoutTemplate /> Painéis prontos
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem onSelect={() => setSendOpen(true)}>
                  <Send /> Enviar resumo
                </DropdownMenuItem>
                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => setConfirmPanel(true)}
                      className="data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger"
                    >
                      <Trash2 /> Excluir painel
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {canEdit && (
              <Button size="sm" className="ml-1" onClick={() => setPanelDialog("new")}>
                <Plus /> Novo painel
              </Button>
            )}
          </div>
        </div>
      )}

      {!panel ? (
        <EmptyState
          icon={<LayoutDashboard />}
          title="Nenhum painel criado"
          action={
            canEdit ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => setReadyOpen(true)}>
                  <LayoutTemplate /> Usar painéis prontos
                </Button>
                <Button variant="outline" onClick={() => setPanelDialog("new")}>
                  <Plus /> Criar do zero
                </Button>
              </div>
            ) : undefined
          }
        >
          {isAdmin
            ? "Comece com os painéis prontos ou monte o seu, gráfico por gráfico."
            : "Ainda não há painéis públicos. Aguarde um administrador criar os painéis."}
        </EmptyState>
      ) : (
        // a chave refaz a entrada suave a cada troca de painel
        <div key={panel.id} className={cn("animate-fade-in", !tvMode && "pt-8")}>
          <header className="mb-7">
            <h3 className="font-display text-2xl font-semibold leading-tight">{panel.name}</h3>
            {panel.description && (
              <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                {panel.description}
              </p>
            )}
          </header>

          {!panel.widgets.length ? (
            <EmptyState
              icon={<BarChart3 />}
              title="Painel sem gráficos"
              action={
                canEdit ? (
                  <Button
                    variant="outline"
                    onClick={() => setEditing({ widget: newMetricWidget(), isNew: true })}
                  >
                    <Plus /> Adicionar gráfico
                  </Button>
                ) : undefined
              }
            >
              {canEdit
                ? "Comece com um modelo pronto, uma métrica ou uma fonte JSON."
                : "Este painel ainda não possui gráficos."}
            </EmptyState>
          ) : (
            <div className="space-y-12">
              {groups.map(({ section, items }) => {
                const pos = sections.findIndex((g) => g.section === section);
                // no Modo TV todas as seções ficam abertas
                const open = !section || tvMode || !closed.has(section.id);
                return (
                  <section key={section?.id ?? "top"} className="space-y-5">
                    {section && (
                      <SectionHeader
                        section={section}
                        count={items.length}
                        open={open}
                        onToggle={() => toggleClosed(section.id)}
                        canEdit={canEdit}
                        isFirst={pos === 0}
                        isLast={pos === sections.length - 1}
                        dropTarget={overId === section.id && dragId !== section.id}
                        drag={{
                          onDragStart: (e) => {
                            e.dataTransfer.effectAllowed = "move";
                            setDragId(section.id);
                          },
                          onDragEnter: () => setOverId(section.id),
                          onDragOver: (e) => canEdit && e.preventDefault(),
                          onDragEnd: endDrag,
                          onDrop: (e) => {
                            e.preventDefault();
                            dropOn(section.id);
                          },
                        }}
                        onAdd={() =>
                          setEditing({
                            widget: newMetricWidget(),
                            isNew: true,
                            sectionId: section.id,
                          })
                        }
                        onEdit={() => setEditingSection({ section, isNew: false })}
                        onShift={(dir) => saveWidgets(shiftSection(panel.widgets, section.id, dir))}
                        onRemove={() => setConfirmWidget(section)}
                      />
                    )}
                    {open && !items.length && canEdit && (
                      <div
                        onDragEnter={() => section && setOverId(section.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (section) dropOn(section.id);
                        }}
                        className="no-print rounded-xl border border-dashed p-6 text-center text-[13px] text-muted-foreground"
                      >
                        Arraste gráficos para cá ou use “+ Gráfico”.
                      </div>
                    )}
                    {open && items.length > 0 && (
                      <div className="print-grid grid grid-cols-1 gap-6 lg:grid-cols-6">
                        {items.map((w) => {
                          const i = panel.widgets.indexOf(w);
                          return (
                            <WidgetCard
                              panelId={panel.id}
                              key={w.id}
                              widget={w}
                              canEdit={canEdit}
                              isFirst={i === 0}
                              isLast={i === panel.widgets.length - 1}
                              dragging={dragId === w.id}
                              dropTarget={overId === w.id && dragId !== w.id}
                              onDragStart={() => setDragId(w.id)}
                              onDragEnter={() => setOverId(w.id)}
                              onDragEnd={endDrag}
                              onDrop={() => dropOn(w.id)}
                              onMove={(to) => saveWidgets(moveItem(panel.widgets, i, to))}
                              onPatch={(patch) =>
                                saveWidgets(
                                  panel.widgets.map((x) =>
                                    x.id === w.id ? ({ ...x, ...patch } as Widget) : x,
                                  ),
                                )
                              }
                              onEdit={() => setEditing({ widget: w, isNew: false })}
                              onRemove={() => setConfirmWidget(w)}
                              onMaximize={() => setMaximized(w)}
                            />
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      <PanelDialog
        value={panelDialog}
        onClose={() => setPanelDialog(null)}
        onReady={() => {
          setPanelDialog(null);
          setReadyOpen(true);
        }}
        onSave={async (p) => {
          await upsert(p);
          setSelectedId(p.id);
          toast.success("Painel salvo.");
        }}
      />
      <ReadyPanelsDialog
        open={readyOpen}
        onClose={() => setReadyOpen(false)}
        panels={panels}
        onAdd={async (list) => {
          await add(list);
          setSelectedId(list[0].id);
        }}
      />
      {editing && (
        <WidgetEditorDialog
          initial={editing.widget}
          isNew={editing.isNew}
          onClose={() => setEditing(null)}
          onSave={async (w) => {
            if (!panel) return;
            const widgets = editing.isNew
              ? addToSection(panel.widgets, w, editing.sectionId ?? null)
              : panel.widgets.map((x) => (x.id === w.id ? w : x));
            await saveWidgets(widgets);
            setEditing(null);
            toast.success("Gráfico salvo.");
          }}
        />
      )}
      {editingSection && (
        <SectionDialog
          value={editingSection.section}
          isNew={editingSection.isNew}
          onClose={() => setEditingSection(null)}
          onSave={async (sec) => {
            if (!panel) return;
            await saveWidgets(
              editingSection.isNew
                ? [...panel.widgets, sec]
                : panel.widgets.map((x) => (x.id === sec.id ? sec : x)),
            );
            setEditingSection(null);
          }}
        />
      )}
      <ConfirmDialog
        open={confirmPanel}
        onOpenChange={setConfirmPanel}
        destructive
        title="Excluir painel?"
        description={`O painel “${panel?.name}” e todos os seus gráficos serão removidos.`}
        confirmLabel="Excluir"
        onConfirm={async () => {
          if (panel) await remove(panel);
          setSelectedId(null);
        }}
      />
      <ConfirmDialog
        open={!!confirmWidget}
        onOpenChange={(o) => !o && setConfirmWidget(null)}
        destructive
        title={confirmWidget?.kind === "section" ? "Remover seção?" : "Remover gráfico?"}
        description={
          confirmWidget?.kind === "section"
            ? `O título “${confirmWidget.title}” será removido. Os gráficos continuam no painel.`
            : `“${confirmWidget?.title}” será removido do painel.`
        }
        confirmLabel="Remover"
        onConfirm={() => saveWidgets(panel!.widgets.filter((w) => w.id !== confirmWidget!.id))}
      />
      {panel && <SendReportDialog open={sendOpen} onOpenChange={setSendOpen} panel={panel} />}
      <Dialog open={!!maximized} onOpenChange={(o) => !o && setMaximized(null)}>
        <DialogContent className="max-w-[min(96vw,1400px)]">
          <DialogHeader>
            <DialogTitle>{maximized?.title}</DialogTitle>
            <DialogDescription>
              {maximized?.kind === "metric"
                ? METRICS[maximized.metric].help
                : maximized?.kind === "json"
                  ? "Fonte JSON externa"
                  : maximized?.kind === "query"
                    ? (readyQuery(maximized.queryId)?.description ??
                      readyQuery(maximized.queryId)?.description ??
                      "Consulta salva")
                    : "Consulta SQL direta"}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {maximized && (
              <WidgetBody
                panelId={panel?.id ?? ""}
                widget={maximized}
                height={Math.round(typeof window !== "undefined" ? window.innerHeight * 0.65 : 600)}
              />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

const CHART_ICONS: Record<MetricChartType, React.ReactNode> = {
  bar: <BarChart3 />,
  barh: <BarChartHorizontal />,
  line: <LineIcon />,
  area: <AreaIcon />,
  donut: <PieIcon />,
  table: <Table2 />,
  kpi: <Hash />,
};

function WidgetCard({
  panelId,
  widget,
  canEdit,
  isFirst,
  isLast,
  dragging,
  dropTarget,
  onDragStart,
  onDragEnter,
  onDragEnd,
  onDrop,
  onMove,
  onPatch,
  onEdit,
  onRemove,
  onMaximize,
}: {
  panelId: string;
  widget: ChartWidget;
  canEdit: boolean;
  isFirst: boolean;
  isLast: boolean;
  dragging: boolean;
  dropTarget: boolean;
  onDragStart: () => void;
  onDragEnter: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  onMove: (to: "first" | "up" | "down" | "last") => void;
  onPatch: (patch: Partial<ChartWidget>) => void;
  onEdit: () => void;
  onRemove: () => void;
  onMaximize: () => void;
}) {
  const iconBtn =
    "grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground [&_svg]:h-4 [&_svg]:w-4";
  return (
    <div
      className={cn(
        "surface lift print-avoid-break group/card relative flex flex-col",
        WIDTH_CLASSES[widget.width],
        widget.width === "full" && "print-full",
        dragging && "scale-[0.98] opacity-40",
        dropTarget && "ring-2 ring-brand ring-offset-2 ring-offset-background",
      )}
      draggable={canEdit}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnter={onDragEnter}
      onDragOver={(e) => canEdit && e.preventDefault()}
      onDragEnd={onDragEnd}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      <div className="break-inside-avoid break-after-avoid flex items-start justify-between gap-2 px-4 pb-3 pt-5 sm:px-6">
        <div className="flex min-w-0 items-start gap-2">
          {canEdit && (
            <span
              className="no-print tv-hide absolute left-0.5 top-5 cursor-grab text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 active:cursor-grabbing"
              title="Arraste para reorganizar"
            >
              <GripVertical className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h4 className="font-display text-base font-semibold leading-snug">{widget.title}</h4>
            <div className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
              {widget.kind === "metric"
                ? `${METRICS[widget.metric].label}${
                    isTimeMetric(widget.metric) ? " em horas corridas" : ""
                  }${
                    widget.groupBy !== "none"
                      ? ` · por ${GROUP_BY_LABELS[widget.groupBy].toLowerCase()}`
                      : ""
                  }`
                : widget.kind === "json"
                  ? "Fonte JSON"
                  : widget.kind === "query"
                    ? (readyQuery(widget.queryId)?.description ?? "Consulta salva")
                    : "Consulta SQL"}
            </div>
          </div>
        </div>
        <div className="no-print tv-hide flex shrink-0 items-center gap-0.5 transition-opacity focus-within:opacity-100 group-hover/card:opacity-100 has-[[data-state=open]]:opacity-100 lg:opacity-0">
          {canEdit && widget.kind === "metric" && (
            <DropdownMenu>
              <DropdownMenuTrigger className={iconBtn} title="Tipo de gráfico">
                {CHART_ICONS[widget.chart]}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Tipo de gráfico</DropdownMenuLabel>
                {(Object.keys(METRIC_CHART_LABELS) as MetricChartType[]).map((c) => (
                  <DropdownMenuItem
                    key={c}
                    onSelect={() => onPatch({ chart: c } as Partial<ChartWidget>)}
                    className={cn(widget.chart === c && "text-brand")}
                  >
                    {CHART_ICONS[c]} {METRIC_CHART_LABELS[c]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger className={iconBtn} title="Largura">
                <Columns2 />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Largura</DropdownMenuLabel>
                {(Object.keys(WIDTH_LABELS) as WidgetWidth[]).map((wd) => (
                  <DropdownMenuItem
                    key={wd}
                    onSelect={() => onPatch({ width: wd })}
                    className={cn(widget.width === wd && "text-brand")}
                  >
                    <span className="flex h-3 w-8 overflow-hidden rounded-sm bg-muted">
                      <span
                        className="h-full bg-brand"
                        style={{ width: { sm: "33%", md: "50%", lg: "66%", full: "100%" }[wd] }}
                      />
                    </span>
                    {WIDTH_LABELS[wd]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button className={iconBtn} title="Ampliar" onClick={onMaximize}>
            <Maximize2 />
          </button>
          {canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger className={iconBtn} title="Mais ações">
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onEdit}>
                  <Settings2 /> Configurar gráfico
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={isFirst} onSelect={() => onMove("first")}>
                  <ArrowUpToLine /> Mover para o início
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isFirst} onSelect={() => onMove("up")}>
                  <ArrowUp /> Mover para cima
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isLast} onSelect={() => onMove("down")}>
                  <ArrowDown /> Mover para baixo
                </DropdownMenuItem>
                <DropdownMenuItem disabled={isLast} onSelect={() => onMove("last")}>
                  <ArrowDownToLine /> Mover para o fim
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={onRemove}
                  className="data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger"
                >
                  <Trash2 /> Remover gráfico
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <div className="px-4 pb-6 pt-1 sm:px-6">
        <WidgetBody panelId={panelId} widget={widget} height={widget.height} />
      </div>
    </div>
  );
}

function WidgetBody({
  panelId,
  widget,
  height,
}: {
  panelId: string;
  widget: ChartWidget;
  height: number;
}) {
  if (widget.kind === "metric") return <MetricWidgetView widget={widget} height={height} />;
  if (widget.kind === "json")
    return <JsonWidgetView panelId={panelId} widget={widget} height={height} />;
  if (widget.kind === "query")
    return <QueryWidgetView panelId={panelId} widget={widget} height={height} />;
  return <SqlWidgetView panelId={panelId} widget={widget} height={height} />;
}

// ---------------------------------------------------------------------------

function PanelDialog({
  value,
  onClose,
  onReady,
  onSave,
}: {
  value: Panel | "new" | null;
  onClose: () => void;
  onReady: () => void;
  onSave: (p: Panel) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [visibility, setVisibility] = React.useState<Panel["visibility"]>("public");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (value && value !== "new") {
      setName(value.name);
      setDescription(value.description ?? "");
      setVisibility(value.visibility);
    } else if (value === "new") {
      setName("");
      setDescription("");
      setVisibility("public");
    }
  }, [value]);

  const submit = async () => {
    if (!name.trim()) return toast.error("Informe o nome do painel.");
    setBusy(true);
    const now = new Date().toISOString();
    try {
      await onSave(
        value && value !== "new"
          ? { ...value, name: name.trim(), description: description.trim(), visibility }
          : {
              id: newId("p"),
              name: name.trim(),
              description: description.trim(),
              visibility,
              widgets: [],
              createdAt: now,
              updatedAt: now,
            },
      );
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{value === "new" ? "Novo painel" : "Configurar painel"}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {value === "new" && (
            <Button variant="outline" size="sm" onClick={onReady}>
              <LayoutTemplate /> Escolher um painel pronto
            </Button>
          )}
          <Field label="Nome">
            <Input
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="Descrição (opcional)">
            <Textarea
              value={description}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Visibilidade">
            <div className="grid gap-2 sm:grid-cols-2">
              {(["public", "private"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVisibility(v)}
                  className={cn(
                    "rounded-lg border p-3 text-left text-sm",
                    visibility === v ? "border-brand bg-brand-soft" : "hover:bg-muted",
                  )}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {v === "public" ? <Globe className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                    {v === "public" ? "Público" : "Privado"}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {v === "public"
                      ? "Disponível aos usuários autorizados da aplicação (não é acesso anônimo)."
                      : "Disponível apenas aos administradores."}
                  </div>
                </button>
              ))}
            </div>
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Spinner />} Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

function WidgetEditorDialog({
  initial,
  isNew,
  onClose,
  onSave,
}: {
  initial: ChartWidget;
  isNew: boolean;
  onClose: () => void;
  onSave: (w: ChartWidget) => Promise<void>;
}) {
  const [w, setW] = React.useState<ChartWidget>(initial);
  const [busy, setBusy] = React.useState(false);
  const metric = w.kind === "metric" ? w : null;
  const setMetric = (patch: Partial<MetricWidget>) =>
    setW((cur) => ({ ...(cur as MetricWidget), ...patch }));

  const switchKind = (kind: ChartWidget["kind"]) => {
    if (kind === w.kind) return;
    const base = { id: w.id, title: w.title, width: w.width, height: w.height };
    setW(
      kind === "metric"
        ? newMetricWidget(base)
        : kind === "json"
          ? // tabelas de fontes JSON costumam ser largas
            newJsonWidget({ ...base, width: w.width === "md" ? "full" : w.width })
          : kind === "query"
            ? newQueryWidget({ ...base, width: w.width === "md" ? "full" : w.width })
            : newSqlWidget(base),
    );
  };

  const save = async () => {
    if (!w.title.trim()) return toast.error("Informe o título.");
    if (w.kind === "json" && !w.sourceIds?.length && !w.url.trim())
      return toast.error("Selecione ao menos uma fonte JSON.");
    if (w.kind === "query" && !w.queryId) return toast.error("Escolha uma consulta salva.");
    setBusy(true);
    try {
      await onSave({ ...w, title: w.title.trim() } as ChartWidget);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{isNew ? "Adicionar gráfico" : "Configurar gráfico"}</DialogTitle>
          <DialogDescription>
            Use o assistente (sem SQL), uma consulta salva em Consultas ou uma fonte JSON (ex.:
            PowerDash).
          </DialogDescription>
          <Segmented
            className="mt-3 w-fit"
            value={w.kind}
            onChange={switchKind}
            options={[
              { value: "metric", label: "Assistente de métricas", icon: <Sparkles /> },
              { value: "query", label: "Consulta salva", icon: <DatabaseSearch /> },
              { value: "json", label: "JSON (PowerDash)", icon: <Braces /> },
              { value: "sql", label: "SQL no banco do GLPI", icon: <Database /> },
            ]}
          />
        </DialogHeader>
        <DialogBody className="space-y-5">
          <div className="grid gap-3 md:grid-cols-[2fr_1fr]">
            <Field label="Título">
              <Input
                value={w.title}
                maxLength={120}
                onChange={(e) => setW({ ...w, title: e.target.value })}
              />
            </Field>
            <Field label="Largura">
              <Select
                value={w.width}
                onChange={(width) => setW({ ...w, width })}
                options={(Object.keys(WIDTH_LABELS) as WidgetWidth[]).map((k) => ({
                  value: k,
                  label: WIDTH_LABELS[k],
                }))}
              />
            </Field>
          </div>
          <Field label="Altura">
            <HeightControl value={w.height} onChange={(height) => setW({ ...w, height })} />
          </Field>

          {metric ? (
            <MetricAssistant value={metric} onChange={setMetric} height={w.height} />
          ) : w.kind === "json" ? (
            <JsonEditor value={w as JsonWidget} onChange={(v) => setW(v)} />
          ) : w.kind === "query" ? (
            <QueryWidgetEditor value={w} onChange={(v) => setW(v)} />
          ) : (
            <SqlEditor value={w as SqlWidget} onChange={(v) => setW(v)} />
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Spinner />} Salvar gráfico
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MetricAssistant({
  value,
  onChange,
  height,
}: {
  value: MetricWidget;
  onChange: (p: Partial<MetricWidget>) => void;
  height: number;
}) {
  const sqlHint = looksLikeSql(value.filters.query) || looksLikeSql(value.title);
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground">Modelos prontos</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {WIDGET_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChange({ ...t.config })}
              className={cn(
                "lift rounded-xl border p-3 text-left text-sm hover:border-brand/60",
                value.metric === t.config.metric &&
                  value.groupBy === t.config.groupBy &&
                  value.chart === t.config.chart &&
                  "border-brand bg-brand-soft ring-1 ring-brand/30",
              )}
            >
              <div className="font-medium">{t.name}</div>
              <div className="text-xs text-muted-foreground">{t.description}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Métrica">
          <Select
            value={value.metric}
            onChange={(metric) => onChange({ metric })}
            options={(Object.keys(METRICS) as MetricId[]).map((k) => ({
              value: k,
              label: METRICS[k].label,
            }))}
          />
        </Field>
        <Field label="Agrupamento">
          <Select
            value={value.groupBy}
            onChange={(groupBy) => onChange({ groupBy })}
            options={(Object.keys(GROUP_BY_LABELS) as GroupBy[]).map((k) => ({
              value: k,
              label: GROUP_BY_LABELS[k],
            }))}
          />
        </Field>
        <Field label="Tipo de gráfico">
          <div className="flex flex-wrap gap-1">
            {(Object.keys(METRIC_CHART_LABELS) as MetricChartType[]).map((k) => (
              <button
                key={k}
                type="button"
                title={METRIC_CHART_LABELS[k]}
                onClick={() => onChange({ chart: k })}
                className={cn(
                  "grid h-9 w-9 place-items-center rounded-lg border transition [&_svg]:h-4 [&_svg]:w-4",
                  value.chart === k
                    ? "border-brand bg-brand text-brand-foreground shadow-sm"
                    : "hover:border-brand/50 hover:bg-brand-soft",
                )}
              >
                {CHART_ICONS[k]}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Limite de itens" hint="0 = sem limite">
          <Input
            type="number"
            min={0}
            max={100}
            value={value.limit}
            onChange={(e) =>
              onChange({
                limit: Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))),
              })
            }
          />
        </Field>
      </div>

      <Notice title={METRICS[value.metric].label}>{METRICS[value.metric].help}</Notice>
      {sqlHint && (
        <Notice variant="warning" title="Isto parece SQL">
          Textos iniciados por SELECT ou WITH devem ser usados na aba “Consulta SQL Direta”. O
          filtro adicional usa a linguagem de pesquisa da aplicação (ex.:{" "}
          <code>status:aberto sla:fora</code>).
        </Notice>
      )}

      <div>
        <div className="mb-2 text-xs font-medium text-muted-foreground">Filtros</div>
        <VisualFilterFields value={value.filters} onChange={(filters) => onChange({ filters })} />
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" /> Prévia ao vivo com
          os dados disponíveis
        </div>
        <div className="rounded-xl border bg-background/50 p-4">
          <MetricWidgetView widget={value} height={Math.min(height, 420)} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Envio manual de resumo
// ---------------------------------------------------------------------------

const DEST_KEY = "pontestur.reportDestinations";
interface Destinations {
  slack: string;
  teams: string;
  email: string;
}

function loadDestinations(): Destinations {
  try {
    return {
      slack: "",
      teams: "",
      email: "",
      ...JSON.parse(localStorage.getItem(DEST_KEY) ?? "{}"),
    };
  } catch {
    return { slack: "", teams: "", email: "" };
  }
}

/** Resumo calculado a partir das métricas da lista de chamados (não do resultado dos gráficos SQL). */
export function buildPanelSummary(
  panel: Panel,
  tickets: Parameters<typeof aggregate>[0],
  referenceDate: string,
  periodLabel: string,
) {
  const lines = [
    `Painel: ${panel.name}`,
    `Período: ${periodLabel}`,
    `Emitido em: ${fmtDateTime(new Date().toISOString())}`,
    "",
  ];
  for (const w of panel.widgets) {
    if (w.kind === "section") {
      lines.push("", w.title.toUpperCase());
      continue;
    }
    if (w.kind !== "metric") {
      lines.push(
        `• ${w.title}: ${w.kind === "json" ? "fonte JSON" : "consulta"} (resultado não incluído no resumo)`,
      );
      continue;
    }
    try {
      const { rows } = aggregate(tickets, { ...w, limit: w.limit || 5 }, referenceDate);
      if (w.groupBy === "none" || rows.length === 1) {
        lines.push(`• ${w.title}: ${formatMetric(rows[0]?.value ?? 0, w.metric)}`);
      } else {
        lines.push(`• ${w.title}:`);
        rows
          .slice(0, w.limit || 5)
          .forEach((r) => lines.push(`   – ${r.label}: ${formatMetric(r.value, w.metric)}`));
      }
    } catch {
      lines.push(`• ${w.title}: filtro inválido`);
    }
  }
  return lines.join("\n");
}

function SendReportDialog({
  open,
  onOpenChange,
  panel,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  panel: Panel;
}) {
  const { tickets, referenceDate, periodLabel, isAdmin } = useDashboard();
  const send = useServerFn(sendReportWebhook);
  const sendEmail = useServerFn(sendReportEmail);
  const getMail = useServerFn(getMailStatus);
  const mail = useQuery({ queryKey: ["mail-status"], queryFn: () => getMail(), enabled: open });
  const mailOn = !!mail.data?.configured && isAdmin;
  const [target, setTarget] = React.useState<"slack" | "teams" | "email">("slack");
  const [dest, setDest] = React.useState<Destinations>(loadDestinations);
  const [busy, setBusy] = React.useState(false);
  const text = React.useMemo(
    () => buildPanelSummary(panel, tickets, referenceDate, periodLabel),
    [panel, tickets, referenceDate, periodLabel],
  );
  const title = `PontesTur — ${panel.name}`;

  const persist = (d: Destinations) => {
    setDest(d);
    localStorage.setItem(DEST_KEY, JSON.stringify(d));
  };

  const submit = async () => {
    if (target === "email" && mailOn) {
      const to = dest.email
        .split(/[,;\s]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!to.length) return toast.error("Informe ao menos um destinatário.");
      setBusy(true);
      try {
        await sendEmail({ data: { to, title, text } });
        toast.success("Resumo enviado por e-mail.");
        onOpenChange(false);
      } catch (e: any) {
        toast.error(`Falha no envio: ${e?.message ?? e}`);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (target === "email") {
      const href = `mailto:${encodeURIComponent(dest.email)}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`;
      window.location.href = href;
      void recordActivity("open_email", panel.name);
      toast.info("Programa de e-mail aberto. Confirme o envio por lá.");
      return;
    }
    const url = dest[target].trim();
    if (webhookKind(url) !== target)
      return toast.error(
        `Informe um webhook válido do ${target === "slack" ? "Slack" : "Microsoft Teams"}.`,
      );
    setBusy(true);
    try {
      await send({ data: { url, title, text } });
      void recordActivity("report_sent", panel.name, { target });
      toast.success("Resumo enviado.");
      onOpenChange(false);
    } catch (e: any) {
      toast.error(`Falha no envio: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Enviar resumo do painel</DialogTitle>
          <DialogDescription>
            O resumo é calculado a partir das métricas da lista de chamados do período; resultados
            de gráficos SQL não são incluídos.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-sm">
            {(["slack", "teams", "email"] as const).map((t) => (
              <button
                key={t}
                className={cn("rounded-md py-1.5", target === t && "bg-card shadow-sm")}
                onClick={() => setTarget(t)}
              >
                {t === "slack" ? "Slack" : t === "teams" ? "Microsoft Teams" : "E-mail"}
              </button>
            ))}
          </div>
          {target === "email" ? (
            <Field
              label="Destinatários"
              hint={
                mailOn
                  ? "Enviado pelo servidor (SMTP). Separe vários e-mails por vírgula."
                  : "Abre o seu programa de e-mail com assunto e corpo preenchidos; o envio não é automático."
              }
            >
              <Input
                value={dest.email}
                placeholder="diretoria@empresa.com.br"
                onChange={(e) => persist({ ...dest, email: e.target.value })}
              />
            </Field>
          ) : (
            <Field label="URL do webhook de entrada" hint="Guardada apenas neste navegador.">
              <Input
                value={dest[target]}
                placeholder={
                  target === "slack"
                    ? "https://hooks.slack.com/services/…"
                    : "https://…webhook.office.com/…"
                }
                onChange={(e) => persist({ ...dest, [target]: e.target.value })}
              />
            </Field>
          )}
          {target !== "email" && !isAdmin && (
            <Notice variant="warning">
              O envio por Slack/Teams é permitido apenas a administradores.
            </Notice>
          )}
          <Field label="Prévia">
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted p-3 text-xs">
              {text}
            </pre>
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || (target !== "email" && !isAdmin)}>
            {busy ? <Spinner /> : <Send />}{" "}
            {target === "email" && !mailOn ? "Abrir e-mail" : "Enviar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
