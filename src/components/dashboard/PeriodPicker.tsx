import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { CalendarRange, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { describePeriod, formatMonth } from "@/lib/glpi/metrics";
import type { DashboardFilters } from "@/lib/glpi/types";
import { cn } from "@/lib/utils";
import { filterSegmentClass } from "./layout/filter-segment";

/** Seleção de qualquer conjunto de meses ou de um intervalo exato de dias. */
export function PeriodPicker({
  months,
  value,
  onChange,
}: {
  months: string[];
  value: DashboardFilters;
  onChange: (patch: Partial<DashboardFilters>) => void;
}) {
  const [mode, setMode] = React.useState<"months" | "range">(value.range ? "range" : "months");
  const [range, setRange] = React.useState(value.range ?? { start: "", end: "" });
  const years = Array.from(new Set(months.map((m) => m.slice(0, 4))))
    .sort()
    .reverse();
  const selected = new Set(value.months);
  const toggle = (m: string) => {
    const next = new Set(selected);
    if (next.has(m)) next.delete(m);
    else next.add(m);
    onChange({ months: Array.from(next).sort(), range: null });
  };
  const lastN = (n: number) => onChange({ months: months.slice(-n), range: null });

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          className={cn(
            filterSegmentClass,
            (value.months.length > 0 || value.range) && "font-medium [&_svg]:text-brand",
          )}
        >
          <CalendarRange />
          <span className="truncate">{describePeriod(value)}</span>
          <ChevronDown className="opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-[22rem] rounded-xl border bg-card p-3 shadow-hover"
        >
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
            <button
              className={cn("rounded-md py-1", mode === "months" && "bg-card shadow-sm")}
              onClick={() => setMode("months")}
            >
              Meses
            </button>
            <button
              className={cn("rounded-md py-1", mode === "range" && "bg-card shadow-sm")}
              onClick={() => setMode("range")}
            >
              Intervalo de datas
            </button>
          </div>
          {mode === "months" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "Todos", fn: () => onChange({ months: [], range: null }) },
                  { label: "Último mês", fn: () => lastN(1) },
                  { label: "3 meses", fn: () => lastN(3) },
                  { label: "6 meses", fn: () => lastN(6) },
                  { label: "12 meses", fn: () => lastN(12) },
                ].map((b) => (
                  <button
                    key={b.label}
                    className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted"
                    onClick={b.fn}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <div className="max-h-72 space-y-3 overflow-y-auto">
                {years.map((y) => (
                  <div key={y}>
                    <div className="mb-1 text-xs font-semibold text-muted-foreground">{y}</div>
                    <div className="grid grid-cols-4 gap-1">
                      {months
                        .filter((m) => m.startsWith(y))
                        .map((m) => (
                          <button
                            key={m}
                            onClick={() => toggle(m)}
                            className={cn(
                              "rounded-md border py-1 text-xs",
                              selected.has(m) && !value.range
                                ? "border-brand bg-brand text-brand-foreground"
                                : "hover:bg-muted",
                            )}
                          >
                            {formatMonth(m)}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
                {!months.length && (
                  <p className="text-xs text-muted-foreground">Sem meses disponíveis.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">
                  Início
                  <Input
                    type="date"
                    value={range.start}
                    onChange={(e) => setRange({ ...range, start: e.target.value })}
                  />
                </label>
                <label className="space-y-1 text-xs">
                  Fim
                  <Input
                    type="date"
                    value={range.end}
                    onChange={(e) => setRange({ ...range, end: e.target.value })}
                  />
                </label>
              </div>
              {range.start && range.end && range.start > range.end && (
                <p className="text-xs text-danger">O início deve ser anterior ao fim.</p>
              )}
              <div className="flex gap-2">
                <Popover.Close asChild>
                  <Button
                    size="sm"
                    disabled={!range.start || !range.end || range.start > range.end}
                    onClick={() => onChange({ range: { ...range }, months: [] })}
                  >
                    Aplicar intervalo
                  </Button>
                </Popover.Close>
                {value.range && (
                  <Button size="sm" variant="ghost" onClick={() => onChange({ range: null })}>
                    Limpar
                  </Button>
                )}
              </div>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Comparações usam o mesmo número de meses (ou dias) imediatamente anterior. Com o mês em
            andamento, só até o mesmo dia.
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
