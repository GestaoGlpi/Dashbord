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
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useSaveDoc, useWorkspaceDoc } from "@/hooks/use-workspace";
import { downloadCsv } from "@/lib/glpi/csv";
import {
  computeKpis,
  fmtDateTime,
  fmtHours,
  fmtNumber,
  fmtPct,
  isLate,
  isSolved,
} from "@/lib/glpi/metrics";
import { EXPORT_HEADER, exportRows, glpiTicketUrl } from "@/lib/glpi/operations";
import { applyQuery, looksLikeSql, QUERY_EXAMPLES } from "@/lib/glpi/query";
import { newId } from "@/lib/glpi/widgets";
import { recordActivity } from "@/lib/workspace";
import { KpiCard, SectionTitle, useDashboard } from "./shared";

interface SavedQuery {
  id: string;
  name: string;
  query: string;
}

const MAX_ROWS = 200;

const SUGGESTIONS = [
  { label: "Abertos fora do SLA", query: "status:aberto sla:fora" },
  { label: "Solução acima de 48 h", query: "solucao:>48" },
  { label: "Resposta acima de 1 h", query: "resposta:>60" },
  { label: "Sistemas ou Inovação", query: "equipe:Sistemas OR equipe:Inovação" },
];

export function QueryTab() {
  const { tickets, referenceDate, options, isAdmin, glpiBaseUrl } = useDashboard();
  const [mode, setMode] = React.useState<"visual" | "advanced">("visual");
  const [text, setText] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [team, setTeam] = React.useState("all");
  const [sla, setSla] = React.useState("all");
  const [category, setCategory] = React.useState("all");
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

  const result = React.useMemo(() => {
    try {
      let list = tickets;
      if (mode === "visual") {
        const q = text.trim().toLowerCase();
        list = list.filter((t) => {
          if (status === "open" && isSolved(t)) return false;
          if (status === "solved" && !isSolved(t)) return false;
          if (team !== "all" && t.team !== team) return false;
          if (category !== "all" && t.category !== category) return false;
          if (sla !== "all" && isLate(t, referenceDate) !== (sla === "out")) return false;
          if (q) {
            const hay = [t.id, t.title, t.client, t.category, t.technician, t.team, t.requester]
              .join(" ")
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
      } else {
        if (looksLikeSql(appliedQuery)) {
          return {
            ok: false as const,
            error:
              "Instruções SELECT … FROM … devem ser usadas no editor de Consulta SQL Direta de um gráfico, não nesta pesquisa.",
          };
        }
        list = applyQuery(list, appliedQuery, referenceDate);
      }
      return { ok: true as const, list };
    } catch (e: any) {
      return { ok: false as const, error: e?.message ?? "Consulta inválida." };
    }
  }, [tickets, mode, text, status, team, category, sla, appliedQuery, referenceDate]);

  const list = result.ok ? result.list : [];
  const k = computeKpis(list, referenceDate);

  const chips: { label: string; clear: () => void }[] = [];
  if (mode === "visual") {
    if (text) chips.push({ label: `Texto: ${text}`, clear: () => setText("") });
    if (status !== "all")
      chips.push({
        label: `Status: ${status === "open" ? "Em aberto" : "Solucionado"}`,
        clear: () => setStatus("all"),
      });
    if (team !== "all") chips.push({ label: `Equipe: ${team}`, clear: () => setTeam("all") });
    if (sla !== "all")
      chips.push({
        label: `SLA: ${sla === "out" ? "Fora" : "Dentro"}`,
        clear: () => setSla("all"),
      });
    if (category !== "all")
      chips.push({ label: `Categoria: ${category}`, clear: () => setCategory("all") });
  }
  const clearAll = () => {
    setText("");
    setStatus("all");
    setTeam("all");
    setSla("all");
    setCategory("all");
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
    downloadCsv("pesquisa-chamados.csv", EXPORT_HEADER, exportRows(list, referenceDate));
    void recordActivity("export_csv", "Pesquisa", { rows: list.length });
  };

  const sel = (opts: string[], all: string) => [
    { value: "all", label: all },
    ...opts.map((o) => ({ value: o, label: o })),
  ];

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
            <div className="grid gap-3 md:grid-cols-5">
              <Field label="Texto livre" className="md:col-span-5">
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
              <Field label="Equipe">
                <Select value={team} onChange={setTeam} options={sel(options.teams, "Todas")} />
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
              <Field label="Categoria" className="md:col-span-2">
                <Select
                  value={category}
                  onChange={setCategory}
                  options={sel(options.categories, "Todas")}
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
          <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-5">
            <KpiCard
              label="Encontrados"
              amount={k.total}
              format={(v) => fmtNumber(v)}
              icon={<Search />}
            />
            <KpiCard
              label="Em aberto"
              amount={k.open}
              format={(v) => fmtNumber(v)}
              tone={k.open ? "warning" : "default"}
            />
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
              tone="success"
            />
            <KpiCard label="Solução média" amount={k.avgSolutionHours} format={fmtHours} />
          </div>
          <Card>
            <div className="flex items-center justify-between gap-2 p-4 pb-2">
              <div className="text-sm text-muted-foreground">
                {list.length > MAX_ROWS
                  ? `Exibindo ${MAX_ROWS} de ${list.length} chamados (a exportação inclui todos).`
                  : `${list.length} chamado(s).`}
              </div>
              <Button size="sm" variant="outline" onClick={exportCsv} disabled={!list.length}>
                <Download /> Exportar CSV
              </Button>
            </div>
            {!list.length ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Nenhum chamado encontrado.
              </p>
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <Table>
                  <THead>
                    <tr>
                      <TH>Nº</TH>
                      <TH>Título</TH>
                      <TH>Cliente</TH>
                      <TH>Equipe</TH>
                      <TH>Técnico</TH>
                      <TH>Categoria</TH>
                      <TH>Abertura</TH>
                      <TH className="text-right">Solução</TH>
                      <TH>SLA</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {list.slice(0, MAX_ROWS).map((t) => {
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
                          <TD>{t.technician}</TD>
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
