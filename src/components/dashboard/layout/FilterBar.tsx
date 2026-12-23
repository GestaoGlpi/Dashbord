import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  Building2,
  Check,
  ChevronDown,
  Search,
  SlidersHorizontal,
  Tag,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { fmtNumber } from "@/lib/glpi/metrics";
import { ALL, type DashboardFilters } from "@/lib/glpi/types";
import { GROUP_BY_LABELS } from "@/lib/glpi/widgets";
import { cn } from "@/lib/utils";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { PeriodPicker } from "../PeriodPicker";
import type { CrossFilter } from "../shared";
import { filterSegmentClass } from "./filter-segment";

export interface FilterOptions {
  teams: string[];
  technicians: string[];
  categories: string[];
  clients: string[];
  priorities: string[];
  types: string[];
  locations: string[];
}

/**
 * Barra única de filtros, igual em todas as abas de análise. Em Cobranças e Comparar o período
 * não aparece: a primeira trata do que está em aberto agora e a segunda escolhe dois períodos.
 */
export function FilterBar({
  months,
  options,
  hide = [],
  filters,
  onChange,
  crossFilters,
  onRemoveCrossFilter,
  onClear,
  count,
  children,
}: {
  months: string[];
  options: FilterOptions;
  /** Filtros que a aba define por conta própria. */
  hide?: ("period" | "team" | "technician")[];
  filters: DashboardFilters;
  onChange: (patch: Partial<DashboardFilters>) => void;
  crossFilters: CrossFilter[];
  onRemoveCrossFilter: (index: number) => void;
  onClear: () => void;
  /** Chamados no recorte (null = nenhum chamado carregado). */
  count: number | null;
  /** Ações à direita (ex.: visões salvas). */
  children?: React.ReactNode;
}) {
  const active =
    (!hide.includes("team") && filters.team !== ALL) ||
    (!hide.includes("technician") && filters.technician !== ALL) ||
    filters.category !== ALL ||
    filters.client !== ALL ||
    filters.priority !== ALL ||
    filters.type !== ALL ||
    filters.location !== ALL ||
    crossFilters.length > 0;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div
        role="group"
        aria-label="Filtros"
        className="flex max-w-full divide-x overflow-x-auto rounded-lg border bg-card [scrollbar-width:none]"
      >
        {!hide.includes("period") && (
          <PeriodPicker months={months} value={filters} onChange={onChange} />
        )}
        {!hide.includes("team") && (
          <OptionPicker
            icon={<UsersRound />}
            label="Equipe"
            allLabel="Todas as equipes"
            searchPlaceholder="Buscar equipe…"
            options={options.teams}
            value={filters.team}
            onChange={(team) => onChange({ team })}
          />
        )}
        {!hide.includes("technician") && (
          <OptionPicker
            icon={<UserRound />}
            label="Técnico"
            allLabel="Todos os técnicos"
            searchPlaceholder="Buscar técnico…"
            options={options.technicians}
            value={filters.technician}
            onChange={(technician) => onChange({ technician })}
          />
        )}
        <OptionPicker
          icon={<Tag />}
          label="Categoria"
          allLabel="Todas as categorias"
          searchPlaceholder="Buscar categoria…"
          options={options.categories}
          value={filters.category}
          onChange={(category) => onChange({ category })}
        />
        <OptionPicker
          icon={<Building2 />}
          label="Cliente"
          allLabel="Todos os clientes"
          searchPlaceholder="Buscar cliente…"
          options={options.clients}
          value={filters.client}
          onChange={(client) => onChange({ client })}
        />
        <MoreFilters options={options} filters={filters} onChange={onChange} />
      </div>
      {crossFilters.map((f, i) => (
        <span
          key={`${f.field}-${f.value}`}
          className="inline-flex items-center gap-1 rounded-md bg-muted py-1 pl-2 pr-1 text-xs"
        >
          <span className="text-muted-foreground">{GROUP_BY_LABELS[f.field]}:</span> {f.label}
          <button
            onClick={() => onRemoveCrossFilter(i)}
            className="rounded p-0.5 text-muted-foreground hover:bg-border hover:text-foreground"
            aria-label={`Remover filtro ${f.label}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {active && (
        <button
          onClick={onClear}
          className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Limpar filtros
        </button>
      )}
      <div className="ml-auto flex items-center gap-1">
        {count != null && (
          <span className="num text-xs text-muted-foreground">
            {fmtNumber(count)} {count === 1 ? "chamado" : "chamados"}
          </span>
        )}
        {children}
      </div>
    </div>
  );
}

/** Prioridade, tipo e localização: juntos, para a barra caber em uma linha. */
function MoreFilters({
  options,
  filters,
  onChange,
}: {
  options: FilterOptions;
  filters: DashboardFilters;
  onChange: (patch: Partial<DashboardFilters>) => void;
}) {
  const fields = [
    { key: "priority", label: "Prioridade", all: "Todas", values: options.priorities },
    { key: "type", label: "Tipo", all: "Todos", values: options.types },
    { key: "location", label: "Localização", all: "Todas", values: options.locations },
  ] as const;
  const active = fields.filter((f) => filters[f.key] !== ALL);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          title={
            active.length
              ? active.map((f) => `${f.label}: ${filters[f.key]}`).join(" · ")
              : "Prioridade, tipo e localização"
          }
          className={cn(filterSegmentClass, active.length > 0 && "font-medium [&_svg]:text-brand")}
        >
          <SlidersHorizontal />
          <span className="truncate">
            {active.length === 1
              ? filters[active[0].key]
              : active.length
                ? `Mais (${active.length})`
                : "Mais"}
          </span>
          <ChevronDown className="opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-64 space-y-3 rounded-xl border bg-card p-3 shadow-hover animate-scale-in"
        >
          {fields.map((f) => (
            <Field
              key={f.key}
              label={f.label}
              hint={f.values.length ? undefined : "Os chamados carregados não trazem este campo."}
            >
              <Select
                value={filters[f.key]}
                onChange={(v) => onChange({ [f.key]: v })}
                options={[
                  { value: ALL, label: f.all },
                  ...f.values.map((v) => ({ value: v, label: v })),
                  // valor salvo que não existe mais nos dados continua visível
                  ...(filters[f.key] !== ALL && !f.values.includes(filters[f.key])
                    ? [{ value: filters[f.key], label: filters[f.key] }]
                    : []),
                ]}
              />
            </Field>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Seletor com busca. */
function OptionPicker({
  icon,
  label,
  allLabel,
  searchPlaceholder,
  options,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  /** Texto do botão sem filtro escolhido. */
  label: string;
  /** Opção que remove o filtro. */
  allLabel: string;
  searchPlaceholder: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const shown = options.filter((o) => !q || o.toLowerCase().includes(q.toLowerCase()));
  const active = value !== ALL;
  return (
    <Popover.Root open={open} onOpenChange={(o) => (setOpen(o), o && setQ(""))}>
      <Popover.Trigger asChild>
        <button
          title={active ? `${label}: ${value}` : allLabel}
          className={cn(filterSegmentClass, active && "font-medium [&_svg]:text-brand")}
        >
          {icon}
          <span className="truncate">{active ? value : label}</span>
          <ChevronDown className="opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-64 rounded-xl border bg-card p-1.5 shadow-hover animate-scale-in"
        >
          <div className="relative mb-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-8 w-full rounded-lg bg-muted pl-8 pr-2 text-sm outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {[ALL, ...shown].map((o) => (
              <button
                key={o}
                onClick={() => {
                  onChange(o);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted",
                  value === o && "font-medium",
                )}
              >
                <Check
                  className={cn(
                    "h-3.5 w-3.5 text-brand",
                    value === o ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className="truncate">{o === ALL ? allLabel : o}</span>
              </button>
            ))}
            {!shown.length && (
              <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                {options.length ? "Nada encontrado." : "Disponível após carregar os chamados."}
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
