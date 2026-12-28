import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore, Download, HardDriveUpload, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Notice, Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { kvGet } from "@/lib/backend/kv";
import { downloadBlob } from "@/lib/glpi/csv";
import { exportBackup, importBackup } from "@/lib/workspace";
import { plural } from "@/lib/utils";

const LEGACY_KEYS = [
  "dataset",
  "panels",
  "panels_private",
  "queries",
  "comparison_charts",
  "refresh_config",
  "report_schedules",
];

/** Dados da versão antiga (guardados só no navegador, em IndexedDB). */
async function readLegacy(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (typeof indexedDB === "undefined") return out;
  for (const k of LEGACY_KEYS) {
    try {
      const v = await kvGet<{ data: unknown }>(`doc:${k}`);
      if (v?.data != null) out[k] = v.data;
    } catch {
      /* sem dados antigos */
    }
  }
  return out;
}

/** Backup (exportar/importar) e migração dos dados antigos do navegador. */
export function BackupSection() {
  const qc = useQueryClient();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [includeDataset, setIncludeDataset] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<{
    documents: Record<string, unknown>;
    source: string;
  } | null>(null);
  const [legacy, setLegacy] = React.useState<Record<string, unknown> | null>(null);

  React.useEffect(() => {
    void readLegacy().then((l) => setLegacy(Object.keys(l).length ? l : null));
  }, []);

  const doExport = async () => {
    setBusy("export");
    try {
      const json = await exportBackup(includeDataset);
      downloadBlob(
        new Blob([json], { type: "application/json" }),
        `painel-glpi-backup-${new Date().toISOString().slice(0, 10)}.json`,
      );
      toast.success("Backup baixado.");
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.app !== "pontestur-glpi-painel" || typeof parsed.documents !== "object")
        throw new Error("Arquivo não é um backup do painel.");
      setPending({ documents: parsed.documents, source: file.name });
    } catch (e: any) {
      toast.error(e?.message ?? "Arquivo inválido.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const apply = async (mode: "replace" | "merge-panels") => {
    if (!pending) return;
    setBusy("import");
    try {
      const r = await importBackup(pending.documents, mode);
      toast.success(`Importado: ${r.imported.length} item(ns).`);
      await qc.invalidateQueries({ queryKey: ["workspace"] });
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setBusy(null);
      setPending(null);
    }
  };

  const describe = (docs: Record<string, unknown>) => {
    const panels =
      ((docs.panels as any)?.panels?.length ?? 0) +
      ((docs.panels_private as any)?.panels?.length ?? 0);
    const parts = [`${panels} painel(is)`];
    if ((docs.queries as any)?.items?.length)
      parts.push(plural((docs.queries as any).items.length, "pesquisa salva", "pesquisas salvas"));
    if ((docs.report_schedules as any)?.items?.length)
      parts.push(plural((docs.report_schedules as any).items.length, "agendamento"));
    if ((docs.dataset as any)?.tickets?.length)
      parts.push(plural((docs.dataset as any).tickets.length, "chamado"));
    return parts.join(", ");
  };

  return (
    <Card id="sec-backup">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ArchiveRestore className="h-4 w-4 text-brand" /> Backup e migração
        </CardTitle>
        <CardDescription>
          Exporte painéis, gráficos, pesquisas, agendamentos, alertas e fontes JSON para um arquivo,
          e importe em outro servidor. O arquivo pode conter tokens de fontes JSON e webhooks:
          guarde-o com cuidado.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {legacy && (
          <Notice
            title="Encontramos dados da versão anterior neste navegador"
            action={
              <Button
                size="sm"
                onClick={() =>
                  setPending({
                    documents: legacy,
                    source: "dados deste navegador (versão anterior)",
                  })
                }
              >
                <HardDriveUpload /> Trazer para o servidor
              </Button>
            }
          >
            {describe(legacy)}. Antes, tudo ficava salvo só no navegador; traga para o servidor para
            não perder e compartilhar com a equipe.
          </Notice>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={doExport} disabled={!!busy}>
            {busy === "export" ? <Spinner /> : <Download />} Exportar backup
          </Button>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch checked={includeDataset} onCheckedChange={setIncludeDataset} /> incluir os
            chamados carregados
          </label>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            {busy === "import" ? <Spinner /> : <Upload />} Importar backup
          </Button>
        </div>
      </CardContent>
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Como importar?</DialogTitle>
            <DialogDescription>
              Origem: {pending?.source}. Conteúdo: {pending ? describe(pending.documents) : ""}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2 text-sm text-muted-foreground">
            <p>
              <b className="text-foreground">Juntar painéis:</b> acrescenta os painéis aos que já
              existem no servidor; as demais configurações do arquivo substituem as atuais.
            </p>
            <p>
              <b className="text-foreground">Substituir tudo:</b> o conteúdo do arquivo substitui o
              do servidor.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={() => apply("replace")} disabled={!!busy}>
              Substituir tudo
            </Button>
            <Button onClick={() => apply("merge-panels")} disabled={!!busy}>
              {busy === "import" && <Spinner />} Juntar painéis
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
