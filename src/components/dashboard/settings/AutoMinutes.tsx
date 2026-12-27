import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { fmtDateTime } from "@/lib/glpi/metrics";

export type AutoMinutesValue = 0 | 5 | 15 | 30 | 60;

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
        options={[
          { value: "0", label: "Desligada" },
          { value: "5", label: "A cada 5 minutos" },
          { value: "15", label: "A cada 15 minutos" },
          { value: "30", label: "A cada 30 minutos" },
          { value: "60", label: "A cada 60 minutos" },
        ]}
      />
    </Field>
  );
}

/** Resultado da última carga. */
export function LastRun({
  state,
}: {
  state:
    | { lastRunAt: string | null; lastStatus: "ok" | "error" | null; lastMessage: string | null }
    | undefined;
}) {
  if (!state?.lastRunAt) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Badge variant={state.lastStatus === "ok" ? "success" : "danger"}>
        {state.lastStatus === "ok" ? "OK" : "Erro"}
      </Badge>
      Última carga: {fmtDateTime(state.lastRunAt)}. {state.lastMessage}
    </div>
  );
}
