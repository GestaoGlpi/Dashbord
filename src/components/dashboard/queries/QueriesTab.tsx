import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, LayoutDashboard, Play, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import { Input, Textarea } from "@/components/ui/input";
import { Notice, Spinner } from "@/components/ui/misc";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { downloadCsv } from "@/lib/glpi/csv";
import { numericColumns } from "@/lib/glpi/json-source";
import { checkLocalSql, QUERY_TEMPLATES, queryScope, type SavedQuery } from "@/lib/glpi/local-sql";
import { getLocalInfoFn, runLocalQueryFn } from "@/lib/glpi/local-query.functions";
import { LOCAL_COLUMNS } from "@/lib/glpi/local-table";
import { fmtNumber } from "@/lib/glpi/metrics";
import { READY_PANELS, readyQuery, READY_QUERIES } from "@/lib/glpi/ready-panels";
import { newId, newQueryWidget, type Panel, type SqlChartType } from "@/lib/glpi/widgets";
import { cn } from "@/lib/utils";
import { PartialNote, useDashboard } from "../shared";
import { ChartColumnFields, inferColumns, TabularResultView } from "../SqlWidget";
import { NoPreviousNote, ScopeNote, TimeNote } from "./QueryWidget";

const DRAFT_KEY = "pontestur.consulta";

interface Draft {
  /** Consulta salva em edição (null = nova). */
  id: string | null;
  name: string;
  sql: string;
  chart: SqlChartType;
  labelColumn?: string;
  valueColumns?: string[];
}
const fromTemplate = (i: number): Draft => ({
  id: null,
  name: QUERY_TEMPLATES[i].name,
  sql: QUERY_TEMPLATES[i].sql,
  chart: "table",
});

const TABLES = [
  { name: "chamados_filtrados", text: "chamados do período e dos filtros do topo" },
  { name: "chamados_anterior", text: "mesmos filtros, no período anterior" },
  { name: "chamados_sem_periodo", text: "filtros do topo, menos o período" },
  { name: "chamados", text: "todos os chamados, sem filtro" },
  {
    name: "clientes_filtrados",
    text: "como chamados_filtrados, com os sem técnico e sem a própria empresa (também clientes_anterior e clientes_sem_periodo)",
  },
  {
    name: "transferencias",
    text: "trocas de equipe e técnico: chamado, tipo, de, para, data, horas",
  },
  { name: "cobrancas", text: "cobranças registradas no painel" },
];
const HELPERS = [
  { name: "comparar(antes, agora)", text: "mostra 42x15 com a variação" },
  { name: "comparar_tempo(antes, agora)", text: "o mesmo para tempos, em segundos" },
  { name: "comparar_pct(antes, agora)", text: "o mesmo para percentuais" },
  { name: "tendencia(antes, agora)", text: "Melhorou, Piorou ou Estável, para tempos" },
  { name: "duracao(segundos)", text: "0d 2h 40m" },
];

/** Central de consultas: SQL livre de leitura sobre a cópia local dos chamados. */
export function QueriesTab() {
  const { params, isSharedDataset, goTo, setPanelId } = useDashboard();
  const qc = useQueryClient();
  const doc = useWorkspaceDoc<{ items: SavedQuery[] }>("local_queries");
  const save = useSaveDoc<{ items: SavedQuery[] }>("local_queries");
  const items = React.useMemo(() => doc.data?.data?.items ?? [], [doc.data]);
  const pub = useWorkspaceDoc<{ panels: Panel[] }>("panels");
  const priv = useWorkspaceDoc<{ panels: Panel[] }>("panels_private");
  const savePub = useSaveDoc<{ panels: Panel[] }>("panels");
  const savePriv = useSaveDoc<{ panels: Panel[] }>("panels_private");
  const panels = [...(pub.data?.data?.panels ?? []), ...(priv.data?.data?.panels ?? [])];
  const getInfo = useServerFn(getLocalInfoFn);
  const info = useQuery({
    queryKey: ["query", "info"],
    queryFn: () => getInfo(),
  });
  const run = useServerFn(runLocalQueryFn);

  const [draft, setDraft] = React.useState<Draft>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "") as Draft;
    } catch {
      return fromTemplate(0);
    }
  });
  React.useEffect(() => sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)), [draft]);
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  /** SQL em exibição: só muda ao executar; os filtros do topo refazem a consulta sozinhos. */
  const [active, setActive] = React.useState(draft.sql);
  const [removing, setRemoving] = React.useState<SavedQuery | null>(null);
  const editor = React.useRef<HTMLTextAreaElement>(null);

  const check = checkLocalSql(active);
  const result = useQuery({
    queryKey: ["query", "preview", active, params],
    queryFn: () => run({ data: { sql: active, params } }),
    enabled: isSharedDataset && check.ok,
    retry: false,
    staleTime: 60_000,
  });
  const error = !check.ok ? check.error : (result.error as Error | null)?.message;
  const execute = () => {
    if (draft.sql === active) void result.refetch();
    else setActive(draft.sql);
  };

  const saved = items.find((q) => q.id === draft.id);
  const dirty = !saved || saved.sql !== draft.sql || saved.name !== draft.name;
  const open = (d: Draft) => {
    setDraft(d);
    setActive(d.sql);
  };

  const persist = async (): Promise<SavedQuery | null> => {
    const name = draft.name.trim();
    if (!name) return (toast.error("Dê um nome à consulta."), null);
    const v = checkLocalSql(draft.sql);
    if (!v.ok) return (toast.error(v.error), null);
    const entry: SavedQuery = {
      id: saved?.id ?? newId("q"),
      name,
      sql: draft.sql,
      updatedAt: new Date().toISOString(),
    };
    try {
      await save.mutateAsync({
        items: saved ? items.map((q) => (q.id === entry.id ? entry : q)) : [...items, entry],
      });
    } catch (e: any) {
      return (toast.error(e?.message ?? String(e)), null);
    }
    patch({ id: entry.id, name });
    // gráficos que usam esta consulta passam a mostrar a versão nova
    void qc.invalidateQueries({ queryKey: ["query"] });
    return entry;
  };

  const addToPanel = async (panel: Panel) => {
    // uma análise pronta sem alterações continua ligada ao original
    const ready = READY_QUERIES.find((x) => x.sql === draft.sql && x.name === draft.name.trim());
    const q = ready ?? (dirty ? await persist() : saved!);
    if (!q) return;
    const widget = newQueryWidget({
      title: q.name,
      queryId: q.id,
      chart: draft.chart,
      labelColumn: draft.labelColumn,
      valueColumns: draft.valueColumns,
      width: draft.chart === "table" || draft.chart === "heatmap" ? "full" : "md",
      ...(ready && { ...ready.view, chart: draft.chart }),
    });
    const isPublic = !!pub.data?.data?.panels.some((p) => p.id === panel.id);
    const list = (isPublic ? pub : priv).data!.data!.panels.map((p) =>
      p.id === panel.id
        ? { ...p, widgets: [...p.widgets, widget], updatedAt: new Date().toISOString() }
        : p,
    );
    try {
      await (isPublic ? savePub : savePriv).mutateAsync({ panels: list });
      toast.success(`Adicionada ao painel “${panel.name}”.`, {
        action: {
          label: "Abrir painel",
          onClick: () => {
            setPanelId(panel.id);
            goTo("panels");
          },
        },
      });
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    }
  };

  /** Insere o nome da coluna ou tabela onde está o cursor. */
  const insert = (text: string) => {
    const el = editor.current;
    const at = el?.selectionStart ?? draft.sql.length;
    const end = el?.selectionEnd ?? at;
    patch({ sql: draft.sql.slice(0, at) + text + draft.sql.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    });
  };

  if (!isSharedDataset)
    return (
      <Notice title="Carregue os chamados para consultar">
        <div className="space-y-3">
          <p>As consultas rodam em uma cópia local dos chamados, que ainda está vazia.</p>
          <Button size="sm" onClick={() => goTo("settings", { settings: "dados" })}>
            Carregar dados
          </Button>
        </div>
      </Notice>
    );

  const usedIn = removing
    ? panels.filter((p) => p.widgets.some((w) => w.kind === "query" && w.queryId === removing.id))
    : [];
  const r = result.data;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav
        aria-label="Consultas"
        className="space-y-4 lg:sticky lg:top-32 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto"
      >
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          onClick={() =>
            open({
              id: null,
              name: "",
              sql: "SELECT equipe, COUNT(*) AS total\n  FROM chamados_filtrados\n GROUP BY equipe",
              chart: "table",
            })
          }
        >
          <Plus /> Nova consulta
        </Button>
        {items.length > 0 && (
          <ListGroup title="Salvas">
            {items.map((q) => (
              <div key={q.id} className="group/q flex items-center">
                <ListItem
                  active={draft.id === q.id}
                  onClick={() => open({ id: q.id, name: q.name, sql: q.sql, chart: "table" })}
                >
                  {q.name}
                </ListItem>
                <button
                  aria-label={`Excluir ${q.name}`}
                  title="Excluir"
                  onClick={() => setRemoving(q)}
                  className="rounded p-1.5 text-muted-foreground opacity-0 hover:text-danger focus-visible:opacity-100 group-hover/q:opacity-100 max-lg:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </ListGroup>
        )}
        {READY_PANELS.map((p) => (
          <ListGroup key={p.key} title={p.name}>
            {p.items
              .flatMap((id) => readyQuery(id) ?? [])
              .map((q) => (
                <ListItem
                  key={q.id}
                  title={q.description}
                  active={!draft.id && draft.name === q.name}
                  onClick={() =>
                    open({
                      id: null,
                      name: q.name,
                      sql: q.sql,
                      chart: q.view.chart ?? "table",
                      labelColumn: q.view.labelColumn,
                    })
                  }
                >
                  {q.name}
                </ListItem>
              ))}
          </ListGroup>
        ))}
        <ListGroup title="Modelos">
          {QUERY_TEMPLATES.map((t, i) => (
            <ListItem
              key={t.name}
              title={t.description}
              active={!draft.id && draft.name === t.name}
              onClick={() => open(fromTemplate(i))}
            >
              {t.name}
            </ListItem>
          ))}
        </ListGroup>
      </nav>

      <div className="min-w-0 space-y-5">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
            <Input
              value={draft.name}
              maxLength={120}
              placeholder="Nome da consulta"
              aria-label="Nome da consulta"
              className="h-8 min-w-40 flex-1"
              onChange={(e) => patch({ name: e.target.value })}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost">
                  <LayoutDashboard /> Adicionar ao painel
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>
                  {panels.length ? "Escolha o painel" : "Crie um painel em Meus Painéis"}
                </DropdownMenuLabel>
                {panels.map((p) => (
                  <DropdownMenuItem key={p.id} onSelect={() => void addToPanel(p)}>
                    {p.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="outline"
              disabled={!dirty || save.isPending}
              onClick={async () => {
                if (await persist()) toast.success("Consulta salva.");
              }}
            >
              {save.isPending ? <Spinner /> : <Save />} {dirty ? "Salvar" : "Salva"}
            </Button>
            <Button size="sm" onClick={execute} disabled={result.isFetching} title="Ctrl + Enter">
              {result.isFetching ? <Spinner /> : <Play />} Executar
            </Button>
          </div>
          <div className="grid xl:grid-cols-[minmax(0,1fr)_17rem]">
            <Textarea
              ref={editor}
              value={draft.sql}
              spellCheck={false}
              aria-label="SQL"
              className="min-h-80 resize-y rounded-none border-0 p-4 font-mono text-[13px] leading-relaxed shadow-none focus-visible:ring-0"
              onChange={(e) => patch({ sql: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  execute();
                }
              }}
            />
            <div className="max-h-96 overflow-y-auto border-t p-3 text-xs xl:border-l xl:border-t-0">
              <Reference title="Tabelas" rows={TABLES} onPick={insert} />
              <Reference
                title="Colunas dos chamados"
                rows={[
                  ...LOCAL_COLUMNS.map((c) => ({ name: c.name, text: c.description })),
                  ...(info.data?.extras ?? []).map((name) => ({ name, text: "campo da origem" })),
                ]}
                onPick={insert}
              />
              <Reference
                title="Funções"
                rows={HELPERS}
                onPick={(n) => insert(n.replace(/\(.*/, "("))}
              />
            </div>
          </div>
        </Card>

        {error ? (
          <Notice variant="danger" title="A consulta não funcionou">
            {error}
          </Notice>
        ) : result.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Consultando…
          </div>
        ) : (
          r && (
            <Card className="space-y-4 p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-1">
                  <ChartColumnFields
                    value={draft}
                    columns={r.columns}
                    numericCols={numericColumns(r)}
                    inferred={inferColumns(r, draft.labelColumn, draft.valueColumns)}
                    onChange={patch}
                  />
                </div>
                <span className="num pb-2 text-xs text-muted-foreground">
                  {fmtNumber(r.totalRows)} {r.totalRows === 1 ? "linha" : "linhas"}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!r.rows.length}
                  onClick={() =>
                    downloadCsv(
                      `${draft.name.trim() || "consulta"}.csv`,
                      r.columns,
                      r.rows.map((row) => r.columns.map((c) => row[c])),
                    )
                  }
                >
                  <Download /> CSV
                </Button>
              </div>
              <TabularResultView
                result={r}
                chart={draft.chart}
                height={420}
                labelColumn={draft.labelColumn}
                valueColumns={draft.valueColumns}
                note={
                  <>
                    <ScopeNote scope={queryScope(active)} />
                    <TimeNote text={r.timeNote} />
                    {r.noPrevious && <NoPreviousNote />}
                    <PartialNote text={r.partialNote} />
                  </>
                }
                emptyMessage="Nenhum dado para os filtros escolhidos."
              />
            </Card>
          )
        )}
      </div>

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        destructive
        title={`Excluir “${removing?.name ?? ""}”?`}
        description={
          usedIn.length
            ? `Ela é usada em: ${usedIn.map((p) => p.name).join(", ")}. Os gráficos desses painéis vão parar de funcionar.`
            : "Esta consulta não é usada em nenhum painel."
        }
        confirmLabel="Excluir"
        onConfirm={async () => {
          await save.mutateAsync({ items: items.filter((q) => q.id !== removing!.id) });
          if (draft.id === removing!.id) patch({ id: null });
        }}
      />
    </div>
  );
}

function ListGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-1 px-2 text-xs font-medium text-muted-foreground">{title}</h2>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function ListItem({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-current={active || undefined}
      className={cn(
        "min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-muted max-lg:block max-lg:w-full lg:w-full",
        active && "bg-muted font-medium",
      )}
    >
      {children}
    </button>
  );
}

function Reference({
  title,
  rows,
  onPick,
}: {
  title: string;
  rows: { name: string; text: string }[];
  onPick: (name: string) => void;
}) {
  return (
    <div className="mb-4 last:mb-0">
      <h3 className="mb-1 font-medium">{title}</h3>
      {rows.map((r) => (
        <button
          key={r.name}
          onClick={() => onPick(r.name)}
          title="Inserir na consulta"
          className="block w-full rounded px-1.5 py-1 text-left hover:bg-muted"
        >
          <span className="font-mono text-foreground">{r.name}</span>
          <span className="block text-muted-foreground">{r.text}</span>
        </button>
      ))}
    </div>
  );
}
