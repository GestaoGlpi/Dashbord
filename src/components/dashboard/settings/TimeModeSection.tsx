import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Timer } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { getTimeModeFn, saveTimeModeFn } from "@/lib/glpi/dataset.functions";
import { TIME_MODE_LABELS, type TimeMode } from "@/lib/glpi/ticket-history";

const HINTS: Record<TimeMode, string> = {
  powerdash:
    "Os números batem com os do PowerDash. Essa fórmula desconta cerca de 7 horas de todo chamado, mesmo no meio da semana.",
  uteis: "Tira só as horas que caíram em sábado ou domingo. É a conta mais fiel.",
  corridas: "Conta tudo, inclusive noites e fins de semana.",
};

/** Regra dos tempos de resposta, resolução e "na nossa mão" nos painéis prontos. */
export function TimeModeSection() {
  const qc = useQueryClient();
  const get = useServerFn(getTimeModeFn);
  const save = useServerFn(saveTimeModeFn);
  const q = useQuery({ queryKey: ["time-mode"], queryFn: () => get(), retry: false });
  const mode = q.data?.mode;
  const change = async (next: TimeMode) => {
    try {
      await save({ data: { mode: next } });
      qc.setQueryData(["time-mode"], { mode: next });
      await qc.invalidateQueries({ queryKey: ["query"] });
      toast.success("Regra de tempo salva.");
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-brand" /> Como contar o tempo
        </CardTitle>
        <CardDescription>
          Vale para os painéis prontos e as consultas. A Visão geral usa sempre horas corridas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!mode ? (
          <Spinner />
        ) : (
          <div className="max-w-md">
            <Field label="Regra" hint={HINTS[mode]}>
              <Select
                value={mode}
                onChange={(v) => void change(v as TimeMode)}
                options={Object.entries(TIME_MODE_LABELS).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </Field>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
