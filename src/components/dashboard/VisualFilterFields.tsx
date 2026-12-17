import { Field } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { MultiCheck } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import type { VisualFilters } from "@/lib/glpi/widgets";
import { useDashboard } from "./shared";

/** Filtros visuais reutilizados: equipe, categoria, cliente, status, SLA e query. */
export function VisualFilterFields({
  value,
  onChange,
  showQuery = true,
}: {
  value: VisualFilters;
  onChange: (v: VisualFilters) => void;
  showQuery?: boolean;
}) {
  const { options } = useDashboard();
  const set = <K extends keyof VisualFilters>(k: K, v: VisualFilters[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Field label="Equipes">
        <MultiCheck
          options={options.teams}
          value={value.team}
          onChange={(v) => set("team", v)}
          emptyLabel="Todas as equipes"
        />
      </Field>
      <Field label="Categorias">
        <MultiCheck
          options={options.categories}
          value={value.category}
          onChange={(v) => set("category", v)}
          emptyLabel="Todas as categorias"
        />
      </Field>
      <Field label="Clientes">
        <MultiCheck
          options={options.clients}
          value={value.client}
          onChange={(v) => set("client", v)}
          emptyLabel="Todos os clientes"
        />
      </Field>
      <Field label="Status">
        <Select
          value={value.status}
          onChange={(v) => set("status", v)}
          options={[
            { value: "all", label: "Todos" },
            { value: "open", label: "Em aberto" },
            { value: "solved", label: "Solucionados" },
          ]}
        />
      </Field>
      <Field label="SLA">
        <Select
          value={value.sla}
          onChange={(v) => set("sla", v)}
          options={[
            { value: "all", label: "Todos" },
            { value: "in", label: "Dentro do SLA" },
            { value: "out", label: "Fora do SLA" },
          ]}
        />
      </Field>
      {showQuery && (
        <Field
          label="Filtro adicional (linguagem de pesquisa)"
          hint="Ex.: solucao:>48 -categoria:Rede"
        >
          <Input
            value={value.query}
            onChange={(e) => set("query", e.target.value)}
            placeholder="status:aberto sla:fora"
          />
        </Field>
      )}
    </div>
  );
}
