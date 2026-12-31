import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { AUTO_MINUTES_OPTIONS, type AutoMinutesValue } from "@/lib/glpi/auto-minutes";
import { fmtDateTime } from "@/lib/glpi/metrics";

export type { AutoMinutesValue };

/** Intervalo da atualização feita pelo servidor. */
export function AutoMinutes({
  value,
  onChange,
}: {
  value: AutoMinutesValue;
  onChange: (v: AutoMinutesValue) => void;
}) {
  return (
    <Field label="Atualização automática" hint="Funciona mesmo com o painel fechado.">
      <Select
        value={String(value)}
        onChange={(v) => onChange(Number(v) as AutoMinutesValue)}
        options={AUTO_MINUTES_OPTIONS}
      />
    </Field>
  );
}

/** Resultado da última carga. */
export function LastRun({
  state,
}: {
  state:
    | {
        lastRunAt: string | null;
        lastStatus: "ok" | "error" | null;
        lastMessage: string | null;
        fullError?: string | null;
      }
    | undefined;
}) {
  if (!state?.lastRunAt) return null;
  const ok = state.lastStatus === "ok";
  // só as alterações estão entrando: a última carga completa foi recusada
  const partial = ok && !!state.fullError;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={partial ? "warning" : ok ? "success" : "danger"}>
        {partial ? "Atenção" : ok ? "OK" : "Erro"}
      </Badge>
      Última carga: {fmtDateTime(state.lastRunAt)}. {state.lastMessage}
      {partial && <span>Última carga completa recusada: {state.fullError}</span>}
    </div>
  );
}
