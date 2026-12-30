import * as React from "react";
import { ChevronDown, ExternalLink, ListTree, TrendingDown, TrendingUp } from "lucide-react";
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
  barColumns,
  barValue,
  continuesGroup,
  groupColumns,
  initials,
  isRankColumn,
  pairTone,
  pairVariation,
  parseDuration,
  parsePair,
  planColumns,
  shortDuration,
  sortRows,
  type ColumnView,
  visibleRows,
  type SortState,
} from "@/lib/glpi/table-view";
import type { Ticket } from "@/lib/glpi/types";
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
/** No PDF, listas longas param aqui; a lista inteira sai pelo CSV. */
const PRINT_ROWS = 20;

/** Posições de cada número de chamado, montadas uma vez por lista e usadas por todas as células. */
const positions = new WeakMap<Ticket[], Map<number, number[]>>();
function positionsOf(tickets: Ticket[]): Map<number, number[]> {
  const ready = positions.get(tickets);
  if (ready) return ready;
  const map = new Map<number, number[]>();
  tickets.forEach((t, i) => {
    const at = map.get(t.id);
    if (at) at.push(i);
    else map.set(t.id, [i]);
  });
  positions.set(tickets, map);
  return map;
}

/** Chamados com os números informados, na ordem da lista de chamados. */
export function ticketsByIds(tickets: Ticket[], ids: number[]): Ticket[] {
  if (!ids.length) return [];
  const map = positionsOf(tickets);
  return Array.from(new Set(ids))
    .flatMap((id) => map.get(id) ?? [])
    .sort((a, b) => a - b)
    .map((i) => tickets[i]);
}

/** Lista de números de chamado como links para o GLPI (+ atalho para o detalhamento). */
export function TicketLinks({
  ids,
  baseUrl,
  raw,
  max = MAX_LINKS,
}: {
  ids: number[];
  baseUrl: string;
  raw: string;
  /** Quantos links mostrar antes de "ver todos". */
  max?: number;
}) {
  const { allTickets } = useDashboard();
  const openDetails = useTicketDetails();
  const known = React.useMemo(() => ticketsByIds(allTickets, ids), [ids, allTickets]);
  // lista longa: mostra as primeiras, e "ver todos" abre o detalhamento completo
  const shown = known.length === ids.length && ids.length > max ? ids.slice(0, max) : ids;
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
  compact,
}: {
  column: string;
  value: unknown;
  variation: unknown;
  /** Pouco espaço: a variação fica ao lado do valor. */
  compact: boolean;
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
  const change = pct != null && (
    <span
      className={cn(
        "text-xs font-medium",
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
  );
  return (
    <div className="num whitespace-nowrap" title={`Anterior x atual: ${String(value)}`}>
      <div className="leading-5">
        <span className="text-[15px] font-semibold">{fmt(pair.current)}</span>
        {compact && change && <span className="ml-1.5">{change}</span>}
      </div>
      <div className="mt-1 text-xs leading-4 text-muted-foreground">
        {!compact && change && <span className="mr-1.5">{change}</span>}
        antes {fmt(pair.previous)}
      </div>
    </div>
  );
}

/** Indicador de melhora ou piora: ícone e texto, nunca só a cor. */
function Trend({ improved }: { improved: boolean }) {
  const Icon = improved ? TrendingDown : TrendingUp;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        improved ? "bg-success-soft text-success" : "bg-danger-soft text-danger",
      )}
      title={improved ? "O tempo diminuiu" : "O tempo aumentou"}
    >
      <Icon className="h-3.5 w-3.5" /> {improved ? "Melhorou" : "Piorou"}
    </span>
  );
}

/** Tamanho do valor na coluna. O número continua escrito ao lado: a barra só ajuda a comparar. */
function Bar({ share }: { share: number }) {
  return (
    <div
      aria-hidden
      className="ml-auto mt-1.5 h-1 w-full max-w-24 overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full bg-[var(--chart-1)]"
        style={{ width: `${Math.min(100, Math.max(share > 0 ? 3 : 0, share * 100))}%` }}
      />
    </div>
  );
}

type Row = Record<string, JsonCell | boolean>;

/** Tabela de fontes JSON e SQL: ordena por coluna e resume "anterior x atual" em uma célula. */
export function ResultTable({
  result,
  ticketColumns,
  baseUrl,
  height,
}: {
  result: { columns: string[]; rows: Row[] };
  ticketColumns: string[];
  baseUrl: string;
  /** Altura do gráfico: define quantas linhas aparecem antes de "Mostrar todas". */
  height: number;
}) {
  const { tvMode } = useDashboard();
  const box = React.useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  // cartão de meia largura e celular: a tabela fica mais compacta para caber
  React.useLayoutEffect(() => {
    if (!box.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 640));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const [all, setAll] = React.useState(false);
  const [sort, setSort] = React.useState<SortState | null>(null);
  const views = React.useMemo(
    () => planColumns(result.columns, result.rows),
    [result.columns, result.rows],
  );
  const compact = narrow || views.length >= 8;
  const right = React.useMemo(() => {
    const set = new Set<string>();
    for (const v of views) {
      if (ticketColumns.includes(v.column) || isRankColumn(v.column)) continue;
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
  const grouped = React.useMemo(() => groupColumns(views, rows), [views, rows]);
  const bars = React.useMemo(
    () => barColumns(views, result.rows, [...ticketColumns, ...grouped]),
    [views, result.rows, ticketColumns, grouped],
  );
  const limit = visibleRows(rows.length, height);
  // recolhida, monta só o que aparece na tela ou na impressão
  const mounted = all ? rows : rows.slice(0, Math.max(limit, PRINT_ROWS));

  const cell = (v: ColumnView, r: Row) => {
    const value = r[v.column];
    if (ticketColumns.includes(v.column))
      return (
        <TicketLinks
          ids={parseTicketIds(value)}
          baseUrl={baseUrl}
          raw={formatCell(value)}
          max={compact ? 1 : undefined}
        />
      );
    if (v.kind === "pair")
      return (
        <PairCell
          column={v.column}
          value={value}
          variation={v.variation ? r[v.variation] : null}
          compact={compact}
        />
      );
    if (typeof value === "string" && isTechnicianColumn(v.column))
      return (
        <span className="-my-1 inline-flex min-h-7 items-center gap-2.5">
          {!compact && (
            <span
              aria-hidden
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand"
            >
              {initials(value)}
            </span>
          )}
          <TechnicianLink name={value} />
        </span>
      );
    if (value === "Melhorou" || value === "Piorou")
      return <Trend improved={value === "Melhorou"} />;
    if (isRankColumn(v.column))
      return <span className="num text-muted-foreground">{formatCell(value)}</span>;
    // zeros recuam para os valores aparecerem
    if (value === 0) return <span className="text-muted-foreground">0</span>;
    return formatCell(value);
  };

  return (
    <>
      <div
        ref={box}
        className="scroll-hint relative overflow-auto print:!max-h-none"
        // aberta por inteiro, uma lista muito longa rola dentro do cartão
        style={all ? { maxHeight: Math.max(height, 640) } : undefined}
      >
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
                  className={cn(
                    "pb-1 first:pl-0 last:pr-1",
                    compact && (narrow ? "px-1.5 sm:px-1.5" : "sm:px-2"),
                  )}
                  title={v.kind === "pair" ? "Ordenar pelo valor atual" : undefined}
                >
                  {prettyColumn(v.column)}
                </SortableTH>
              ))}
            </tr>
          </thead>
          <tbody>
            {mounted.map((r, i) => {
              const same = grouped.size > 0 && continuesGroup(views, rows, i);
              const last = i === (all ? rows.length : limit) - 1;
              return (
                <tr
                  key={i}
                  className={cn(
                    "transition-colors hover:bg-muted/50",
                    // a linha separa grupos; dentro do grupo, só o espaço
                    i > 0 && !same && "border-t border-border",
                    !all && i >= limit && "hidden",
                    i < PRINT_ROWS ? "print:table-row" : "print:hidden",
                  )}
                >
                  {views.map((v) => {
                    const isTicket = ticketColumns.includes(v.column);
                    const isRight = right.has(v.column);
                    const max = bars.get(v.column);
                    const size = max ? barValue(r[v.column]) : null;
                    return (
                      <td
                        key={v.column}
                        className={cn(
                          "align-top first:pl-0 last:pr-1",
                          narrow ? "px-1.5" : "px-2",
                          !compact && "sm:px-3",
                          grouped.size > 0
                            ? cn(same ? "pt-1.5" : "pt-4", last ? "pb-1" : "pb-2")
                            : "py-3",
                          v === views[0] && !isRight && "font-medium",
                          isTicket && (compact ? "min-w-28" : "min-w-52"),
                          isRight && "num whitespace-nowrap text-right",
                          isRankColumn(v.column) && "w-px pr-6",
                          !isTicket &&
                            !isRight &&
                            (String(r[v.column] ?? "").length <= 32
                              ? "whitespace-nowrap"
                              : "min-w-48"),
                        )}
                      >
                        {same && grouped.has(v.column) ? (
                          <span className="sr-only">{formatCell(r[v.column])}</span>
                        ) : (
                          cell(v, r)
                        )}
                        {max && size != null && <Bar share={size / max} />}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > PRINT_ROWS && (
        <p className="print-only mt-2 text-xs text-muted-foreground">
          Primeiras {PRINT_ROWS} de {rows.length} linhas
        </p>
      )}
      {tvMode && limit < rows.length && (
        <p className="no-print mt-3 text-xs text-muted-foreground">
          Mostrando {limit} de {rows.length} linhas
        </p>
      )}
      {limit < rows.length && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="no-print tv-hide mt-3 inline-flex h-8 items-center gap-1.5 self-start rounded-lg border px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", all && "rotate-180")} />
          {all ? "Mostrar menos" : `Mostrar as ${rows.length} linhas`}
        </button>
      )}
    </>
  );
}
