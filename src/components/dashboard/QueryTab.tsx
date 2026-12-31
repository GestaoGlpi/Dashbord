import * as React from "react";
import {
  Bookmark,
  Code2,
  Download,
  ExternalLink,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Segmented } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, THead, TR } from "@/components/ui/table";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { downloadCsv } from "@/lib/glpi/csv";
import {
  computeKpis,
  dayKey,
  fmtDateTime,
  fmtHours,
  fmtNumber,
  fmtPct,
  formatDay,
  isLate,
  isSolved,
} from "@/lib/glpi/metrics";
import { EXPORT_HEADER, exportRows, glpiTicketUrl } from "@/lib/glpi/operations";
import {
  applyQuery,
  looksLikeSql,
  QUERY_EXAMPLES,
  textMatcher,
  ticketNumber,
} from "@/lib/glpi/query";
import { newId } from "@/lib/glpi/widgets";
import { recordActivity } from "@/lib/workspace";
import { TechnicianLink } from "./technician/TechnicianLink";
import { SortableTH } from "@/components/ui/sortable";
import { sortRows, type SortState } from "@/lib/glpi/table-view";
import type { Ticket } from "@/lib/glpi/types";
import { KpiCard, SectionTitle, slaTone, useDashboard, useScreenCsv } from "./shared";
import { plural } from "@/lib/utils";

/** Colunas do resultado e o valor usado para ordenar. */
const COLUMNS: {
  id: string;
  label: string;
  right?: boolean;
  get: (t: Ticket, referenceDate: string) => unknown;
}[] = [
  { id: "id", label: "Nº", get: (t) => t.id },
  { id: "title", label: "Título", get: (t) => t.title },
  { id: "client", label: "Cliente", get: (t) => t.client },
  { id: "team", label: "Equipe", get: (t) => t.team },
  { id: "technician", label: "Técnico", get: (t) => t.technician },
  { id: "category", label: "Categoria", get: (t) => t.category },
  { id: "openedAt", label: "Abertura", get: (t) => new Date(t.openedAt).getTime() },
  { id: "solution", label: "Solução", right: true, get: (t) => t.solutionHours },
  { id: "sla", label: "SLA", get: (t, ref) => (isLate(t, ref) ? "Fora" : "Dentro") },
];

interface SavedQuery {
  id: string;
  name: string;
  query: string;
}

const MAX_ROWS = 200;
/** Sem coluna escolhida, os chamados mais recentes vêm primeiro. */
const NEWEST_FIRST: SortState = { column: "openedAt", dir: "desc" };

const SUGGESTIONS = [
  { label: "Abertos fora do SLA", query: "status:aberto sla:fora" },
  { label: "Solução acima de 48 h", query: "solucao:>48" },
  { label: "Resposta acima de 1 h", query: "resposta:>60" },
  { label: "Sistemas ou Inovação", query: "equipe:Sistemas OR equipe:Inovação" },
];

/** @param initialText busca trazida do "Buscar…" do topo. */
export function QueryTab({ initialText = "" }: { initialText?: string }) {
  const { tickets, allTickets, dataset, referenceDate, isAdmin, glpiBaseUrl } = useDashboard();
  const [mode, setMode] = React.useState<"visual" | "advanced">("visual");
  const [text, setText] = React.useState(initialText);
  // ignora o período e os demais filtros do topo
  const [everywhere, setEverywhere] = React.useState(false);
  const [status, setStatus] = React.useState("all");
  const [sla, setSla] = React.useState("all");
  const [query, setQuery] = React.useState("");
  const [appliedQuery, setAppliedQuery] = React.useState("");
  const saved = useWorkspaceDoc<{ items: SavedQuery[] }>("queries");
  const saveQueries = useSaveDoc<{ items: SavedQuery[] }>("queries");
  const savedItems = saved.data?.data?.items ?? [];

  // query aplicada após 300 ms (ou imediatamente com Enter/Buscar)
  React.useEffect(() => {
    const t = setTimeout(() => setAppliedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  const searching =
    mode === "visual" ? !!text.trim() || status !== "all" || sla !== "all" : !!appliedQuery.trim();
  const number = mode === "visual" ? ticketNumber(text) : null;
  const result = React.useMemo(() => {
    // o que casa com a busca em todo o conjunto; os filtros do topo recortam depois
    const search = (all: Ticket[]): Ticket[] => {
      if (mode === "visual") {
        const matches = textMatcher(text);
        return all.filter((t) => {
          if (status === "open" && isSolved(t)) return false;
          if (status === "solved" && !isSolved(t)) return false;
          if (sla !== "all" && isLate(t, referenceDate) !== (sla === "out")) return false;
          return matches(t);
        });
      }
      if (looksLikeSql(appliedQuery))
        throw new Error(
          "Instruções SELECT … FROM … devem ser usadas no editor de Consulta SQL Direta de um gráfico, não nesta pesquisa.",
        );
      return applyQuery(all, appliedQuery, referenceDate);
    };
    try {
      if (!searching)
        return { ok: true as const, list: everywhere ? allTickets : tickets, outside: 0 };
      const all = search(allTickets);
      const inFilters = new Set(tickets);
      const list = everywhere ? all : all.filter((t) => inFilters.has(t));
      // número exato: aparece mesmo fora dos filtros
      const exact = number == null ? undefined : allTickets.find((t) => t.id === number);
      const forced = exact && !list.includes(exact) ? exact : undefined;
      if (forced) list.push(forced);
      const shown = new Set(list);
      const outside = all.filter((t) => !shown.has(t)).length;
      return { ok: true as const, list, outside, forced };
    } catch (e: any) {
      return { ok: false as const, error: e?.message ?? "Consulta inválida." };
    }
  }, [
    tickets,
    allTickets,
    everywhere,
    searching,
    number,
    mode,
    text,
    status,
    sla,
    appliedQuery,
    referenceDate,
  ]);

  const list = result.ok ? result.list : [];
  const outside = result.ok ? result.outside : 0;
  const [chosenSort, setSort] = React.useState<SortState | null>(null);
  const sort = chosenSort ?? NEWEST_FIRST;
  const col = COLUMNS.find((c) => c.id === sort.column);
  const sorted = col ? sortRows(list, (t) => col.get(t, referenceDate), sort.dir) : list;
  const k = computeKpis(list, referenceDate);

  const chips: { label: string; clear: () => void }[] = [];
  if (mode === "visual") {
    if (text) chips.push({ label: `Texto: ${text}`, clear: () => setText("") });
    if (status !== "all")
      chips.push({
        label: `Status: ${status === "open" ? "Em aberto" : "Solucionado"}`,
        clear: () => setStatus("all"),
      });
    if (sla !== "all")
      chips.push({
        label: `SLA: ${sla === "out" ? "Fora" : "Dentro"}`,
        clear: () => setSla("all"),
      });
  }
  if (everywhere) chips.push({ label: "Em todos os chamados", clear: () => setEverywhere(false) });
  const clearAll = () => {
    setEverywhere(false);
    setText("");
    setStatus("all");
    setSla("all");
    setQuery("");
    setAppliedQuery("");
  };

  const applyQueryText = (q: string) => {
    setMode("advanced");
    setQuery(q);
    setAppliedQuery(q);
  };

  const saveCurrent = async () => {
    const q = mode === "advanced" ? query.trim() : "";
    if (!q) return toast.error("Escreva uma query no modo avançado para salvar.");
    const name = window.prompt("Nome da pesquisa salva:", q.slice(0, 40));
    if (!name?.trim()) return;
    await saveQueries.mutateAsync({
      items: [...savedItems, { id: newId("q"), name: name.trim(), query: q }],
    });
    toast.success("Pesquisa salva para todos os usuários.");
  };

  const exportCsv = () => {
    downloadCsv("pesquisa-chamados.csv", EXPORT_HEADER, exportRows(sorted, referenceDate));
    void recordActivity("export_csv", "Pesquisa", { rows: list.length });
  };
  useScreenCsv("da pesquisa", list.length, exportCsv);

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Pesquisa de chamados"
        description="Busque por texto e filtros visuais ou use a linguagem de filtro própria no modo avançado."
        actions={
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "visual", label: "Visual", icon: <SlidersHorizontal /> },
              { value: "advanced", label: "Avançado — Query", icon: <Code2 /> },
            ]}
          />
        }
      />

      <Card>
        <CardContent className="space-y-4 pt-4">
          {mode === "visual" ? (
            <div className="grid gap-3 md:grid-cols-4">
              <Field label="Texto livre" className="md:col-span-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder="Título, cliente, categoria, técnico, número…"
                  />
                </div>
              </Field>
              <Field label="Status">
                <Select
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: "all", label: "Todos" },
                    { value: "open", label: "Em aberto" },
                    { value: "solved", label: "Solucionado" },
                  ]}
                />
              </Field>
              <Field label="SLA">
                <Select
                  value={sla}
                  onChange={setSla}
                  options={[
                    { value: "all", label: "Todos" },
                    { value: "in", label: "Dentro" },
                    { value: "out", label: "Fora" },
                  ]}
                />
              </Field>
            </div>
          ) : (
            <div className="space-y-2">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setAppliedQuery(query);
                }}
              >
                <Input
                  className="font-mono text-sm"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder='status:aberto sla:fora   ·   cliente:"Hotel Sol" -categoria:Rede'
                  aria-label="Query"
                />
                <Button type="submit">
                  <Search /> Buscar
                </Button>
                {isAdmin && (
                  <Button type="button" variant="outline" onClick={saveCurrent}>
                    <Bookmark /> Salvar
                  </Button>
                )}
              </form>
              <p className="text-xs text-muted-foreground">
                Linguagem própria, <b>não SQL</b>. Campos: status, sla, cliente, categoria, equipe,
                tecnico, requerente, solucao, resposta, data, mes, id. Termos combinam por E; use
                OR/OU para alternativas, “-” para excluir, aspas para expressões e &gt; &lt; &gt;=
                &lt;= para números e datas. Exemplos:{" "}
                {QUERY_EXAMPLES.map((q) => (
                  <button
                    key={q}
                    className="mx-1 font-mono text-brand hover:underline"
                    onClick={() => applyQueryText(q)}
                  >
                    {q}
                  </button>
                ))}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Sugestões:</span>
            {SUGGESTIONS.map((s) => (
              <button
                key={s.query}
                className="rounded-full border bg-card px-3 py-1 text-xs transition hover:border-brand/50 hover:bg-brand-soft hover:text-brand"
                onClick={() => applyQueryText(s.query)}
              >
                {s.label}
              </button>
            ))}
            {savedItems.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 rounded-full border border-brand/40 bg-brand-soft px-2.5 py-0.5 text-xs"
              >
                <button onClick={() => applyQueryText(s.query)} title={s.query}>
                  <Bookmark className="mr-1 inline h-3 w-3" />
                  {s.name}
                </button>
                {isAdmin && (
                  <button
                    title="Remover pesquisa salva"
                    onClick={() =>
                      saveQueries.mutate({ items: savedItems.filter((x) => x.id !== s.id) })
                    }
                    className="text-muted-foreground hover:text-danger"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>

          {(chips.length > 0 || (mode === "advanced" && query)) && (
            <div className="flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <Badge key={c.label} variant="outline" className="gap-1">
                  {c.label}
                  <button onClick={c.clear} aria-label={`Remover ${c.label}`}>
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              <Button size="sm" variant="ghost" onClick={clearAll}>
                Limpar todos os filtros
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {!result.ok ? (
        <Notice variant="danger" title="Consulta inválida">
          {result.error}
        </Notice>
      ) : (
        <>
          <div className="kpi-strip grid grid-cols-2 md:grid-cols-5">
            <KpiCard
              label="Encontrados"
              amount={k.total}
              format={(v) => fmtNumber(v)}
              icon={<Search />}
            />
            <KpiCard label="Em aberto" amount={k.open} format={(v) => fmtNumber(v)} />
            <KpiCard
              label="Fora do SLA"
              amount={k.late}
              format={(v) => fmtNumber(v)}
              tone={k.late ? "danger" : "default"}
            />
            <KpiCard
              label="Dentro do SLA"
              amount={k.slaPct}
              format={(v) => fmtPct(v)}
              tone={slaTone(k.slaPct)}
            />
            <KpiCard
              label="Solução média"
              amount={k.avgSolutionHours}
              format={fmtHours}
              hint="em horas corridas"
            />
          </div>
          <Card>
            <div className="flex items-center justify-between gap-2 p-4 pb-2">
              <div className="text-sm text-muted-foreground">
                {list.length > MAX_ROWS
                  ? `Exibindo ${
                      sort.column === "openedAt" && sort.dir === "desc"
                        ? `os ${MAX_ROWS} mais recentes`
                        : MAX_ROWS
                    } de ${fmtNumber(list.length)} chamados (a exportação inclui todos).`
                  : `${plural(list.length, "chamado")}.`}
                {result.forced && ` O nº ${result.forced.id} está fora dos filtros escolhidos.`}
                {list.length > 0 && outside > 0 && (
                  <>
                    {" "}
                    <button
                      className="text-brand underline-offset-4 hover:underline"
                      onClick={() => setEverywhere(true)}
                    >
                      Mostrar mais {fmtNumber(outside)} fora dos filtros do topo
                    </button>
                  </>
                )}
              </div>
              <Button size="sm" variant="outline" onClick={exportCsv} disabled={!list.length}>
                <Download /> Exportar CSV
              </Button>
            </div>
            {!list.length ? (
              <div className="space-y-3 p-6 text-center text-sm text-muted-foreground">
                {outside > 0 ? (
                  <>
                    <p>
                      Nenhum chamado dentro do período e dos filtros do topo, mas há{" "}
                      <b className="num text-foreground">{fmtNumber(outside)}</b> fora deles.
                    </p>
                    <Button size="sm" onClick={() => setEverywhere(true)}>
                      <Search /> Procurar em todos os chamados
                    </Button>
                  </>
                ) : (
                  <>
                    <p>
                      {searching
                        ? "Nenhum chamado encontrado, nem fora dos filtros do topo."
                        : "Nenhum chamado no período e nos filtros do topo."}
                    </p>
                    {searching && dataset.source === "glpi-api" && (
                      <p className="mx-auto max-w-xl text-xs">
                        O painel não mostra chamados sem técnico, de técnicos fora da lista
                        {dataset.coverageStart &&
                          ` nem abertos antes de ${formatDay(dayKey(dataset.coverageStart))}`}
                        . Eles podem existir no GLPI.
                      </p>
                    )}
                    {number != null && glpiTicketUrl(glpiBaseUrl, number) && (
                      <a
                        href={glpiTicketUrl(glpiBaseUrl, number)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-brand hover:underline"
                      >
                        Procurar o nº {number} no GLPI <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <Table>
                  <THead>
                    <tr>
                      {COLUMNS.map((c) => (
                        <SortableTH
                          key={c.id}
                          id={c.id}
                          sort={sort}
                          onSort={setSort}
                          align={c.right ? "right" : "left"}
                          first={c.right || c.id === "openedAt" ? "desc" : "asc"}
                          className="whitespace-nowrap"
                        >
                          {c.label}
                        </SortableTH>
                      ))}
                    </tr>
                  </THead>
                  <TBody>
                    {sorted.slice(0, MAX_ROWS).map((t) => {
                      const url = glpiTicketUrl(glpiBaseUrl, t.id);
                      const late = isLate(t, referenceDate);
                      return (
                        <TR key={t.id}>
                          <TD className="num">
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-brand hover:underline"
                              >
                                {t.id} <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              t.id
                            )}
                          </TD>
                          <TD>{t.title}</TD>
                          <TD>{t.client}</TD>
                          <TD>{t.team}</TD>
                          <TD>
                            <TechnicianLink name={t.technician} />
                          </TD>
                          <TD>{t.category}</TD>
                          <TD className="whitespace-nowrap">{fmtDateTime(t.openedAt)}</TD>
                          <TD className="num text-right">
                            {t.solutionHours == null ? "Em aberto" : fmtHours(t.solutionHours)}
                          </TD>
                          <TD>
                            <Badge variant={late ? "danger" : "success"}>
                              {late ? "Fora" : "Dentro"}
                            </Badge>
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
