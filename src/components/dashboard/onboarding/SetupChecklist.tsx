import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useWorkspaceDoc } from "@/hooks/use-workspace";
import { getSqlConfig } from "@/lib/glpi/sql.functions";
import { loadApiConfig } from "@/lib/glpi/sync";
import { isSection } from "@/lib/glpi/sections";
import type { Panel } from "@/lib/glpi/widgets";
import { cn } from "@/lib/utils";
import { useDashboard } from "../shared";

const dismissKey = (userId: string) => `pontestur.passos-dispensados:${userId}`;

/**
 * Primeiros passos do administrador, marcados sozinhos conforme são concluídos.
 * Some quando tudo está pronto; com os chamados carregados, também pode ser dispensado.
 */
export function SetupChecklist() {
  const { user, isAdmin, isSharedDataset, glpiBaseUrl, goTo } = useDashboard();
  const [dismissed, setDismissed] = React.useState(
    () => localStorage.getItem(dismissKey(user.id)) === "1",
  );
  const getConfig = useServerFn(getSqlConfig);
  const sql = useQuery({
    queryKey: ["setup", "sql-config"],
    queryFn: () => getConfig(),
    enabled: isAdmin,
    staleTime: 0,
  });
  const pub = useWorkspaceDoc<{ panels: Panel[] }>("panels", isAdmin);
  const priv = useWorkspaceDoc<{ panels: Panel[] }>("panels_private", isAdmin);
  if (!isAdmin || sql.isLoading || pub.isLoading || priv.isLoading) return null;

  const panels = [...(pub.data?.data?.panels ?? []), ...(priv.data?.data?.panels ?? [])];
  const steps = [
    {
      title: "Conectar o GLPI",
      text: "Pelo banco de dados, pela API ou importando um CSV.",
      done: isSharedDataset || !!sql.data?.configured || !!loadApiConfig(),
      action: "Conectar",
      run: () => goTo("settings", { settings: "dados" }),
    },
    {
      title: "Carregar os chamados",
      text: "Preenche os indicadores, as cobranças e as páginas por técnico.",
      done: isSharedDataset,
      action: "Carregar",
      run: () => goTo("settings", { settings: "dados" }),
    },
    {
      title: "Informar o endereço do GLPI",
      text: "Faz os números de chamado abrirem direto no GLPI.",
      done: !!glpiBaseUrl,
      action: "Informar",
      run: () => goTo("settings", { settings: "painel" }),
    },
    {
      title: "Criar um painel com gráficos",
      text: "A partir de um modelo, de uma métrica ou de uma fonte JSON.",
      done: panels.some((p) => p.widgets.some((w) => !isSection(w))),
      action: "Criar",
      run: () => goTo("panels"),
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length || (dismissed && isSharedDataset)) return null;
  const next = steps.findIndex((s) => !s.done);

  return (
    <Card className="no-print overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Primeiros passos</h2>
          <p className="num text-xs text-muted-foreground">
            {done} de {steps.length} concluídos
          </p>
        </div>
        {isSharedDataset && (
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            title="Dispensar"
            aria-label="Dispensar primeiros passos"
            onClick={() => {
              localStorage.setItem(dismissKey(user.id), "1");
              setDismissed(true);
            }}
          >
            <X />
          </Button>
        )}
      </div>
      <ol className="divide-y">
        {/* com os chamados carregados, só o que falta (não ocupa a Visão geral) */}
        {steps.map((s, i) =>
          s.done && isSharedDataset ? null : (
            <li key={s.title} className="flex items-center gap-3 px-4 py-3">
              <span
                className={cn(
                  "num grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs",
                  s.done
                    ? "border-transparent bg-success-soft text-success"
                    : i === next
                      ? "border-brand font-semibold text-brand"
                      : "text-muted-foreground",
                )}
              >
                {s.done ? <Check className="h-3.5 w-3.5" aria-label="Concluído" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className={cn("text-sm", s.done ? "text-muted-foreground" : "font-medium")}>
                  {s.title}
                </div>
                {!s.done && <div className="text-xs text-muted-foreground">{s.text}</div>}
              </div>
              {!s.done && (
                <Button size="sm" variant={i === next ? "default" : "ghost"} onClick={s.run}>
                  {s.action}
                </Button>
              )}
            </li>
          ),
        )}
      </ol>
    </Card>
  );
}
