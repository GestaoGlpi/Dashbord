import * as React from "react";
import { BellRing, Download, Megaphone, Search, Siren, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState, Segmented } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useChargeConfig, useChargeRecords } from "@/hooks/use-charges";
import { chargeStatus, type ChargeCandidate } from "@/lib/glpi/charges";
import { cn, plural } from "@/lib/utils";
import { downloadCsv } from "@/lib/glpi/csv";
import { CHARGE_EXPORT_HEADER, chargeExportRows } from "@/lib/glpi/charge-export";
import { recordActivity } from "@/lib/workspace";
import { uniqueSorted, useDashboard, useScreenCsv } from "../shared";
import { useCharge } from "./ChargeDialog";
import { ChargeRow } from "./ChargeRow";
import { TechnicianLink } from "../technician/TechnicianLink";
import { useChargeCandidates } from "./use-charge-candidates";

type LevelFilter = "all" | "urgent" | "critical" | "attention";
type GroupMode = "technician" | "team";

export function ChargesTab() {
  const { allTickets, scopedTickets, dataset, priority } = useDashboard();
  const cfg = useChargeConfig();
  const { byTicket } = useChargeRecords();
  const charge = useCharge();
  const candidates = useChargeCandidates(scopedTickets, priority);
  const [level, setLevel] = React.useState<LevelFilter>("all");
  const [groupMode, setGroupMode] = React.useState<GroupMode>("technician");
  const [q, setQ] = React.useState("");
  const [hideRecent, setHideRecent] = React.useState(false);

  const isRecent = (c: ChargeCandidate) => !!chargeStatus(byTicket.get(c.ticket.id), cfg)?.recent;

  const filtered = candidates.filter((c) => {
    if (level === "urgent" ? !c.assessment.urgent : level !== "all" && c.assessment.level !== level)
      return false;
    if (hideRecent && isRecent(c)) return false;
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      if (
        !String(c.ticket.id).includes(s) &&
        !c.ticket.title.toLowerCase().includes(s) &&
        !c.ticket.category.toLowerCase().includes(s)
      )
        return false;
    }
    return true;
  });

  const groups = React.useMemo(() => {
    const m = new Map<string, ChargeCandidate[]>();
    for (const c of filtered) {
      const k = c.ticket[groupMode];
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return Array.from(m.entries()).sort(
      (a, b) =>
        // quem tem chamado de cliente prioritário vem antes
        Number(b[1].some((c) => c.assessment.urgent)) -
          Number(a[1].some((c) => c.assessment.urgent)) ||
        b[1].filter((c) => c.assessment.level === "critical").length -
          a[1].filter((c) => c.assessment.level === "critical").length ||
        b[1].length - a[1].length,
    );
  }, [filtered, groupMode]);

  const urgent = candidates.filter((c) => c.assessment.urgent).length;
  const critical = candidates.filter((c) => c.assessment.level === "critical").length;
  const attention = candidates.length - critical;
  const recentCount = candidates.filter(isRecent).length;

  // na mesma ordem da tela: por grupo, do mais urgente ao menos
  const exportCsv = () => {
    const items = groups.flatMap(([, list]) => list);
    downloadCsv("cobrancas.csv", CHARGE_EXPORT_HEADER, chargeExportRows(items, byTicket));
    void recordActivity("export_csv", "Cobranças", { rows: items.length });
  };
  useScreenCsv("das cobranças", filtered.length, exportCsv);

  if (dataset.source === "none" || !allTickets.length)
    return (
      <EmptyState icon={<Megaphone />} title="Nenhum chamado carregado">
        A cobrança usa os chamados em aberto carregados no painel. Conecte o banco do GLPI (ou a
        API, ou importe um CSV) em Configurações e carregue os chamados.
      </EmptyState>
    );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          tone="danger"
          icon={<Siren />}
          label="Críticos"
          value={critical}
          hint="Cliente prioritário, SLA estourado ou parado/sem resposta além do limite crítico"
          active={level === "critical"}
          onClick={() => setLevel(level === "critical" ? "all" : "critical")}
        />
        <StatCard
          tone="warning"
          icon={<AlertTriangle />}
          label="Atenção"
          value={attention}
          hint="SLA perto de vencer ou parado além do limite de atenção"
          active={level === "attention"}
          onClick={() => setLevel(level === "attention" ? "all" : "attention")}
        />
        <StatCard
          tone="brand"
          icon={<BellRing />}
          label={`Cobrados nas últimas ${cfg.cooldownHours}h`}
          value={recentCount}
          hint="Clique para esconder os já cobrados recentemente"
          active={hideRecent}
          onClick={() => setHideRecent((v) => !v)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          value={level}
          onChange={setLevel}
          options={[
            { value: "all", label: `Todos (${candidates.length})` },
            ...(priority ? [{ value: "urgent" as const, label: `Urgentes (${urgent})` }] : []),
            { value: "critical", label: `Críticos (${critical})` },
            { value: "attention", label: `Atenção (${attention})` },
          ]}
        />
        <Select
          className="w-48"
          aria-label="Agrupar por"
          value={groupMode}
          onChange={setGroupMode}
          options={[
            { value: "technician", label: "Agrupar por técnico" },
            { value: "team", label: "Agrupar por equipe" },
          ]}
        />
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nº, título ou categoria"
            className="pl-8"
          />
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={!filtered.length}>
          <Download /> Exportar CSV
        </Button>
      </div>

      {!groups.length ? (
        <EmptyState icon={<BellRing />} title="Nada para cobrar">
          {candidates.length
            ? "Nenhum chamado com estes filtros."
            : "Nenhum chamado em aberto passou dos limites de atenção. Os limites ficam em Configurações → Avisos."}
        </EmptyState>
      ) : (
        groups.map(([group, items]) => {
          const crit = items.filter((c) => c.assessment.level === "critical").length;
          const teamsOf =
            groupMode === "team"
              ? plural(new Set(items.map((c) => c.ticket.technician)).size, "técnico")
              : uniqueSorted(items.map((c) => c.ticket.team)).join(", ");
          return (
            <Card key={group} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b bg-muted/40 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {groupMode === "technician" ? <TechnicianLink name={group} /> : group}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {teamsOf}: {plural(items.length, "chamado")}
                    {crit ? `, ${plural(crit, "crítico")}` : ""}
                  </div>
                </div>
                {items.length > 1 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto"
                    onClick={() =>
                      charge({ items, recipient: groupMode === "team" ? `equipe ${group}` : group })
                    }
                  >
                    <Megaphone /> Cobrar todos ({items.length})
                  </Button>
                )}
              </div>
              <ul className="divide-y">
                {items.map((c) => (
                  <ChargeRow
                    key={c.ticket.id}
                    candidate={c}
                    showTechnician={groupMode === "team"}
                  />
                ))}
              </ul>
            </Card>
          );
        })
      )}
    </div>
  );
}

function StatCard({
  tone,
  icon,
  label,
  value,
  hint,
  active,
  onClick,
}: {
  tone: "danger" | "warning" | "brand";
  icon: React.ReactNode;
  label: string;
  value: number;
  hint: string;
  active: boolean;
  onClick: () => void;
}) {
  const color = { danger: "text-danger", warning: "text-warning", brand: "text-brand" }[tone];
  const bg = { danger: "bg-danger-soft", warning: "bg-warning-soft", brand: "bg-brand-soft" }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      className={cn(
        "flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-input",
        active && "ring-2 ring-brand/40",
      )}
    >
      <span
        className={cn(
          "grid h-10 w-10 place-items-center rounded-xl [&_svg]:h-5 [&_svg]:w-5",
          bg,
          color,
        )}
      >
        {icon}
      </span>
      <span>
        <span className="block text-[13px] font-medium text-muted-foreground">{label}</span>
        <span className={cn("num text-2xl font-semibold", color)}>{value}</span>
      </span>
    </button>
  );
}
