import * as React from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { buildReadyPanel, hasReadyPanel, READY_PANELS } from "@/lib/glpi/ready-panels";
import type { Panel } from "@/lib/glpi/widgets";
import { useDashboard } from "./shared";

/** Escolha dos painéis prontos; os que já existem não são duplicados. */
export function ReadyPanelsDialog({
  open,
  onClose,
  panels,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  panels: Panel[];
  onAdd: (list: Panel[]) => Promise<void>;
}) {
  const { isSharedDataset, goTo } = useDashboard();
  const missing = READY_PANELS.filter((p) => !hasReadyPanel(panels, p));
  const [off, setOff] = React.useState<string[]>([]);
  const [visibility, setVisibility] = React.useState<Panel["visibility"]>("public");
  const [busy, setBusy] = React.useState(false);
  const chosen = missing.filter((p) => !off.includes(p.key));

  const submit = async () => {
    setBusy(true);
    try {
      await onAdd(chosen.map((p) => buildReadyPanel(p, visibility)));
      toast.success(
        chosen.length === 1 ? "Painel adicionado." : `${chosen.length} painéis adicionados.`,
      );
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Painéis prontos</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {!isSharedDataset && (
            <Notice title="Os chamados ainda não foram carregados">
              <div className="space-y-3">
                <p>
                  Os painéis podem ser adicionados agora, mas ficam vazios até a primeira carga.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => goTo("settings", { settings: "dados" })}
                >
                  Carregar dados
                </Button>
              </div>
            </Notice>
          )}
          <ul className="divide-y rounded-lg border">
            {READY_PANELS.map((p) => {
              const added = !missing.includes(p);
              return (
                <li key={p.key}>
                  <label className="flex items-start gap-3 px-3 py-2.5 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[var(--brand)]"
                      checked={added || !off.includes(p.key)}
                      disabled={added || busy}
                      onChange={(e) =>
                        setOff((o) =>
                          e.target.checked ? o.filter((k) => k !== p.key) : [...o, p.key],
                        )
                      }
                    />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{p.name}</span>
                      <span className="block text-xs text-muted-foreground">{p.description}</span>
                    </span>
                    {added && (
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Check className="h-3.5 w-3.5" /> Já adicionado
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          {missing.length > 0 && (
            <Field label="Quem pode ver">
              <Select
                value={visibility}
                onChange={(v) => setVisibility(v as Panel["visibility"])}
                options={[
                  { value: "public", label: "Todos os usuários" },
                  { value: "private", label: "Só administradores" },
                ]}
              />
            </Field>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {missing.length ? "Cancelar" : "Fechar"}
          </Button>
          {missing.length > 0 && (
            <Button onClick={submit} disabled={busy || !chosen.length}>
              {busy && <Spinner />} Adicionar{" "}
              {chosen.length === 1 ? "1 painel" : `${chosen.length} painéis`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
