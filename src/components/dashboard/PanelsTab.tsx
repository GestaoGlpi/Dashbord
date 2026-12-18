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
  Globe,
  GripVertical,
  Hash,
  LayoutDashboard,
  LineChart as LineIcon,
  Lock,
  Maximize2,
  MoreHorizontal,
  PieChart as PieIcon,
  Pencil,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  AreaChart as AreaIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
  moveItem,
  newId,
  newMetricWidget,
  newJsonWidget,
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
  type Widget,
  type WidgetWidth,
} from "@/lib/glpi/widgets";
import { recordActivity } from "@/lib/workspace";
import { cn } from "@/lib/utils";
import { HeightControl } from "./HeightControl";
import { MetricWidgetView } from "./MetricWidgetView";
import { SectionTitle, useDashboard } from "./shared";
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
  return {
    panels: [...publicPanels, ...privatePanels],
    loading: pub.isLoading || (isAdmin && priv.isLoading),
    upsert,
    remove,
  };
}

export function PanelsTab() {
  const { isAdmin, tvMode } = useDashboard();
  const { panels, loading, upsert, remove } = usePanels();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [panelDialog, setPanelDialog] = React.useState<Panel | "new" | null>(null);
  const [editing, setEditing] = React.useState<{ widget: Widget; isNew: boolean } | null>(null);
  const [confirmPanel, setConfirmPanel] = React.useState(false);
  const [confirmWidget, setConfirmWidget] = React.useState<Widget | null>(null);
  const [sendOpen, setSendOpen] = React.useState(false);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const [maximized, setMaximized] = React.useState<Widget | null>(null);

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

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-10 text-muted-foreground">
        <Spinner /> Carregando painéis…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!tvMode && (
        <SectionTitle
          title="Meus Painéis"
          icon={<LayoutDashboard />}
          description="Clique nos gráficos para ver chamados ou filtrar o painel. Arraste os cartões para reorganizar."
          actions={
            <>
              {panel && (
                <Button variant="outline" onClick={() => setSendOpen(true)} className="no-print">
                  <Send /> Enviar resumo
                </Button>
              )}
              {canEdit && (
                <Button onClick={() => setPanelDialog("new")} className="no-print">
                  <Plus /> Novo painel
                </Button>
              )}
            </>
          }
        />
      )}
      {!tvMode && panels.length > 1 && (
        <div className="no-print flex gap-2 overflow-x-auto pb-1">
          {panels.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-all",
                p.id === panel?.id
                  ? "border-brand bg-card text-brand shadow-md shadow-brand/10"
                  : "bg-card/60 text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {p.visibility === "public" ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              {p.name}
              <span className="rounded-full bg-muted px-1.5 text-[10px] text-muted-foreground">
                {p.widgets.length}
              </span>
            </button>
          ))}
        </div>
      )}

      {!panel ? (
        <EmptyState
          icon={<LayoutDashboard className="h-10 w-10" />}
          title="Nenhum painel criado"
          action={
            canEdit ? (
              <Button onClick={() => setPanelDialog("new")}>
                <Plus /> Criar novo painel
              </Button>
            ) : undefined
          }
        >
          {isAdmin
            ? "Crie um painel e adicione gráficos a partir de modelos prontos, do assistente ou de consultas SQL."
            : "Ainda não há painéis públicos. Aguarde um administrador criar os painéis."}
        </EmptyState>
      ) : (
        <>
          <div className="surface flex flex-wrap items-center justify-between gap-3 px-5 py-4 animate-fade-in">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-semibold">{panel.name}</h3>
                <Badge variant={panel.visibility === "public" ? "default" : "muted"}>
                  {panel.visibility === "public" ? (
                    <Globe className="h-3 w-3" />
                  ) : (
                    <Lock className="h-3 w-3" />
                  )}
                  {panel.visibility === "public" ? "Público" : "Privado"}
                </Badge>
              </div>
              {panel.description && (
                <p className="text-sm text-muted-foreground">{panel.description}</p>
              )}
            </div>
            {canEdit && (
              <div className="no-print flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setPanelDialog(panel)}>
                  <Pencil /> Configurar painel
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmPanel(true)}>
                  <Trash2 /> Excluir painel
                </Button>
                <Button
                  size="sm"
                  onClick={() => setEditing({ widget: newMetricWidget(), isNew: true })}
                >
                  <Plus /> Adicionar gráfico
                </Button>
              </div>
            )}
          </div>

          {!panel.widgets.length ? (
            <EmptyState icon={<BarChart3 className="h-10 w-10" />} title="Painel sem gráficos">
              {canEdit
                ? "Use “Adicionar gráfico” para incluir indicadores."
                : "Este painel ainda não possui gráficos."}
            </EmptyState>
          ) : (
            <div className="print-grid stagger grid grid-cols-1 gap-4 lg:grid-cols-6">
              {panel.widgets.map((w, i) => (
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
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDrop={() => {
                    if (!dragId || dragId === w.id) return;
                    const from = panel.widgets.findIndex((x) => x.id === dragId);
                    const next = [...panel.widgets];
                    const [item] = next.splice(from, 1);
                    next.splice(i, 0, item);
                    setDragId(null);
                    setOverId(null);
                    void saveWidgets(next);
                  }}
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
              ))}
              {canEdit && (
                <button
                  onClick={() => setEditing({ widget: newMetricWidget(), isNew: true })}
                  className="no-print group flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-input text-muted-foreground transition hover:border-brand hover:bg-brand-soft/40 hover:text-brand lg:col-span-2"
                >
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-muted transition group-hover:scale-110 group-hover:bg-brand group-hover:text-brand-foreground">
                    <Plus className="h-5 w-5" />
                  </span>
                  <span className="text-sm font-medium">Adicionar gráfico</span>
                </button>
              )}
            </div>
          )}
        </>
      )}

      <PanelDialog
        value={panelDialog}
        onClose={() => setPanelDialog(null)}
        onSave={async (p) => {
          await upsert(p);
          setSelectedId(p.id);
          toast.success("Painel salvo.");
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
              ? [...panel.widgets, w]
              : panel.widgets.map((x) => (x.id === w.id ? w : x));
            await saveWidgets(widgets);
            setEditing(null);
            toast.success("Gráfico salvo.");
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
        title="Remover gráfico?"
        description={`“${confirmWidget?.title}” será removido do painel.`}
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
  widget: Widget;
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
  onPatch: (patch: Partial<Widget>) => void;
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
      <div className="flex items-start justify-between gap-2 px-5 pb-1 pt-4">
        <div className="flex min-w-0 items-start gap-2">
          {canEdit && (
            <span
              className="no-print tv-hide -ml-2 mt-0.5 cursor-grab text-muted-foreground/40 transition group-hover/card:text-muted-foreground active:cursor-grabbing"
              title="Arraste para reorganizar"
            >
              <GripVertical className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h4 className="truncate font-display text-[15px] font-semibold">{widget.title}</h4>
            <div className="text-xs text-muted-foreground">
              {widget.kind === "metric" ? (
                <>
                  {METRICS[widget.metric].label}
                  {widget.groupBy !== "none" &&
                    ` · por ${GROUP_BY_LABELS[widget.groupBy].toLowerCase()}`}
                </>
              ) : widget.kind === "json" ? (
                <span className="inline-flex items-center gap-1">
                  <Braces className="h-3 w-3" /> Fonte JSON
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Database className="h-3 w-3" /> Consulta SQL
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="no-print tv-hide flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/card:opacity-100">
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
                    onSelect={() => onPatch({ chart: c } as Partial<Widget>)}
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
                  className="text-danger data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger"
                >
                  <Trash2 /> Remover gráfico
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      <div className="px-5 pb-5 pt-2">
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
  widget: Widget;
  height: number;
}) {
  if (widget.kind === "metric") return <MetricWidgetView widget={widget} height={height} />;
  if (widget.kind === "json")
    return <JsonWidgetView panelId={panelId} widget={widget} height={height} />;
  return <SqlWidgetView panelId={panelId} widget={widget} height={height} />;
}

// ---------------------------------------------------------------------------

function PanelDialog({
  value,
  onClose,
  onSave,
}: {
  value: Panel | "new" | null;
  onClose: () => void;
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
  initial: Widget;
  isNew: boolean;
  onClose: () => void;
  onSave: (w: Widget) => Promise<void>;
}) {
  const [w, setW] = React.useState<Widget>(initial);
  const [busy, setBusy] = React.useState(false);
  const metric = w.kind === "metric" ? w : null;
  const setMetric = (patch: Partial<MetricWidget>) =>
    setW((cur) => ({ ...(cur as MetricWidget), ...patch }));

  const switchKind = (kind: Widget["kind"]) => {
    if (kind === w.kind) return;
    const base = { id: w.id, title: w.title, width: w.width, height: w.height };
    setW(
      kind === "metric"
        ? newMetricWidget(base)
        : kind === "json"
          ? // tabelas de fontes JSON costumam ser largas
            newJsonWidget({ ...base, width: w.width === "md" ? "full" : w.width })
          : newSqlWidget(base),
    );
  };

  const save = async () => {
    if (!w.title.trim()) return toast.error("Informe o título.");
    if (w.kind === "json" && !w.sourceIds?.length && !w.url.trim())
      return toast.error("Selecione ao menos uma fonte JSON.");
    setBusy(true);
    try {
      await onSave({ ...w, title: w.title.trim() } as Widget);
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
            Configure por assistente (sem SQL), por consulta SQL direta ao banco GLPI ou por uma
            fonte JSON (ex.: PowerDash).
          </DialogDescription>
          <Segmented
            className="mt-3 w-fit"
            value={w.kind}
            onChange={switchKind}
            options={[
              { value: "metric", label: "Assistente de métricas", icon: <Sparkles /> },
              { value: "sql", label: "Consulta SQL Direta", icon: <Database /> },
              { value: "json", label: "JSON (PowerDash)", icon: <Braces /> },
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
    if (w.kind !== "metric") {
      lines.push(
        `• ${w.title}: ${w.kind === "json" ? "fonte JSON" : "consulta SQL"} (resultado não incluído no resumo)`,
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
