import * as React from "react";
import { ExternalLink, ListTree, TrendingDown, TrendingUp } from "lucide-react";
import { SortableTH } from "@/components/ui/sortable";
import {
  isTechnicianColumn,
  parseTicketIds,
  prettyColumn,
  toNumber,
  type JsonCell,
} from "@/lib/glpi/json-source";
import { glpiTicketUrl } from "@/lib/glpi/operations";
import {
  pairTone,
  pairVariation,
  parseDuration,
  parsePair,
  planColumns,
  shortDuration,
  sortRows,
  type ColumnView,
  type SortState,
} from "@/lib/glpi/table-view";
import { cn } from "@/lib/utils";
import { useDashboard } from "./shared";
import { TechnicianLink } from "./technician/TechnicianLink";
import { useTicketDetails } from "./TicketDetails";

export function formatCell(v: unknown) {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString("pt-BR");
  if (typeof v === "string") {
    if (/^\d+d \d+h \d+m$/.test(v)) return shortDuration(parseDuration(v)!);
    if (/^-?\d+\.\d+%$/.test(v)) return v.replace(".", ",");
  }
  return String(v);
}

const MAX_LINKS = 6;

/** Lista de números de chamado como links para o GLPI (+ atalho para o detalhamento). */
export function TicketLinks({
  ids,
  baseUrl,
  raw,
}: {
  ids: number[];
  baseUrl: string;
  raw: string;
}) {
  const { allTickets } = useDashboard();
  const openDetails = useTicketDetails();
  const known = React.useMemo(() => {
    const set = new Set(ids);
    return allTickets.filter((t) => set.has(t.id));
  }, [ids, allTickets]);
  // lista longa: mostra as primeiras, e "ver todos" abre o detalhamento completo
  const shown =
    known.length === ids.length && ids.length > MAX_LINKS ? ids.slice(0, MAX_LINKS) : ids;
  if (!ids.length) return <span className="text-muted-foreground">{raw || "—"}</span>;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((id) => {
        const url = glpiTicketUrl(baseUrl, id);
        return url ? (
          <a
            key={id}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir chamado no GLPI"
            className="num inline-flex items-center gap-0.5 rounded-md border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-xs text-brand transition hover:bg-brand hover:text-brand-foreground"
          >
            #{id} <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <span key={id} className="num rounded-md bg-muted px-1.5 py-0.5 text-xs">
            #{id}
          </span>
        );
      })}
      {known.length > 0 && (
        <button
          onClick={() =>
            openDetails({ title: `Chamados ${ids.map((i) => `#${i}`).join(", ")}`, tickets: known })
          }
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Ver no detalhamento (chamados presentes nos dados carregados)"
        >
          <ListTree className="h-3 w-3" />{" "}
          {shown.length < ids.length ? `ver todos (${ids.length})` : `ver ${known.length}`}
        </button>
      )}
    </div>
  );
}

const fmtCount = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

/**
 * "42x15" com a sua variação: o valor atual em destaque, a variação ao lado e o anterior abaixo.
 * Tempos e taxas têm cor (melhorou ou piorou); quantidade de chamados é neutra.
 */
function PairCell({
  column,
  value,
  variation,
}: {
  column: string;
  value: unknown;
  variation: unknown;
}) {
  const pair = parsePair(value);
  if (!pair) return <span className="font-semibold">{formatCell(value)}</span>;
  const fmt = pair.duration
    ? shortDuration
    : pair.percent
      ? (n: number) => `${fmtCount(n)}%`
      : fmtCount;
  // percentuais mudam em pontos percentuais
  const pct = pair.percent ? pair.current - pair.previous : pairVariation(pair, variation);
  const tone = pairTone(pair, column);
  const flat = pct == null || Math.abs(pct) < 0.05;
  const digits = pct != null && Math.abs(pct) >= 100 ? 0 : 1;
  return (
    <div className="num whitespace-nowrap" title={`Anterior x atual: ${String(value)}`}>
      <span className="font-semibold">{fmt(pair.current)}</span>
      {pct != null && (
        <span
          className={cn(
            "ml-1.5 text-xs",
            flat || tone === "neutral"
              ? "text-muted-foreground"
              : tone === "good"
                ? "text-success"
                : "text-danger",
          )}
        >
          {pct > 0 && !flat ? "+" : ""}
          {pct.toLocaleString("pt-BR", {
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
          })}
          {pair.percent ? " p.p." : "%"}
        </span>
      )}
      <div className="text-xs text-muted-foreground">antes {fmt(pair.previous)}</div>
    </div>
  );
}

/** Indicador de melhora ou piora: ícone e texto, nunca só a cor. */
function Trend({ improved }: { improved: boolean }) {
  const Icon = improved ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-medium",
        improved ? "text-success" : "text-danger",
      )}
      title={improved ? "O tempo diminuiu" : "O tempo aumentou"}
    >
      <Icon className="h-3.5 w-3.5" /> {improved ? "Melhorou" : "Piorou"}
    </span>
  );
}

type Row = Record<string, JsonCell | boolean>;

/** Tabela de fontes JSON e SQL: ordena por coluna e resume "anterior x atual" em uma célula. */
export function ResultTable({
  result,
  ticketColumns,
  baseUrl,
}: {
  result: { columns: string[]; rows: Row[] };
  ticketColumns: string[];
  baseUrl: string;
}) {
  const [sort, setSort] = React.useState<SortState | null>(null);
  const views = React.useMemo(
    () => planColumns(result.columns, result.rows),
    [result.columns, result.rows],
  );
  const right = React.useMemo(() => {
    const set = new Set<string>();
    for (const v of views) {
      if (ticketColumns.includes(v.column)) continue;
      const values = result.rows.map((r) => r[v.column]).filter((x) => x != null && x !== "");
      if (
        v.kind === "pair" ||
        (values.length && values.every((x) => toNumber(x) != null || parseDuration(x) != null))
      )
        set.add(v.column);
    }
    return set;
  }, [views, result.rows, ticketColumns]);
  const rows = React.useMemo(
    () => (sort ? sortRows(result.rows, (r) => r[sort.column], sort.dir) : result.rows),
    [result.rows, sort],
  );

  const cell = (v: ColumnView, r: Row) => {
    const value = r[v.column];
    if (ticketColumns.includes(v.column))
      return <TicketLinks ids={parseTicketIds(value)} baseUrl={baseUrl} raw={formatCell(value)} />;
    if (v.kind === "pair")
      return (
        <PairCell column={v.column} value={value} variation={v.variation ? r[v.variation] : null} />
      );
    if (typeof value === "string" && isTechnicianColumn(v.column))
      return <TechnicianLink name={value} />;
    if (value === "Melhorou" || value === "Piorou")
      return <Trend improved={value === "Melhorou"} />;
    return formatCell(value);
  };

  return (
    <div className="scroll-hint min-h-0 flex-auto overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-[1] bg-card text-xs text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]">
          <tr>
            {views.map((v) => (
              <SortableTH
                key={v.column}
                id={v.column}
                sort={sort}
                onSort={setSort}
                align={right.has(v.column) ? "right" : "left"}
                className="first:pl-0 last:pr-1"
                title={v.kind === "pair" ? "Ordenar pelo valor atual" : undefined}
              >
                {prettyColumn(v.column)}
              </SortableTH>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/60 last:border-0 hover:bg-muted/60">
              {views.map((v) => {
                const isTicket = ticketColumns.includes(v.column);
                const isRight = right.has(v.column);
                return (
                  <td
                    key={v.column}
                    className={cn(
                      "px-2 py-2 align-top first:pl-0 last:pr-1 sm:px-3",
                      isTicket && "min-w-52",
                      isRight && "num whitespace-nowrap text-right",
                      !isTicket &&
                        !isRight &&
                        (String(r[v.column] ?? "").length <= 32 ? "whitespace-nowrap" : "min-w-48"),
                    )}
                  >
                    {cell(v, r)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
