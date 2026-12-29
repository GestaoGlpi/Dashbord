import * as React from "react";
import { BellRing, Database, FileUp, HardDrive, LayoutDashboard, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Notice, Spinner } from "@/components/ui/misc";
import { useDeleteDoc, useSaveDoc } from "@/hooks/use-workspace";
import { importTicketsFromCsv } from "@/lib/glpi/csv";
import { fmtDateTime, fmtNumber } from "@/lib/glpi/metrics";
import type { Dataset } from "@/lib/glpi/types";
import { recordActivity } from "@/lib/workspace";
import { newPriorityAlertRule, type AlertRule } from "@/lib/glpi/alerts";
import { AlertsSection } from "./AlertsSection";
import { PriorityClientsSection } from "./priority/PriorityClientsSection";
import { BackupSection } from "./BackupSection";
import { ChargeChannelsSection } from "./charges/ChargeChannelsSection";
import { ChargeSettingsSection } from "./charges/ChargeSettingsSection";
import { DbConnectionSection } from "./DbConnectionSection";
import { JsonSourcesSection } from "./JsonSourcesSection";
import { KpiSourcesSection } from "./KpiSourcesSection";
import { SqlSyncSection } from "./SqlSyncSection";
import { GlpiApiSection } from "./settings/GlpiApiSection";
import { MailSection } from "./settings/MailSection";
import { JsonTicketsSection } from "./settings/JsonTicketsSection";
import { TimeModeSection } from "./settings/TimeModeSection";
import { RefreshSettings } from "./RefreshSettings";
import { ScheduleSection } from "./ScheduleSection";
import { cn, plural } from "@/lib/utils";
import { SectionTitle, useDashboard, type SettingsSection } from "./shared";

const SOURCE_LABELS: Record<Dataset["source"], string> = {
  none: "Nenhum chamado carregado",
  csv: "Importação CSV",
  "glpi-sql": "Banco do GLPI",
  "glpi-api": "API REST GLPI",
  json: "PowerDash (JSON)",
};

const PARTS: { id: SettingsSection; label: string; description: string; icon: React.ReactNode }[] =
  [
    {
      id: "dados",
      label: "Dados",
      description: "De onde vêm os chamados e as fontes JSON.",
      icon: <Database />,
    },
    {
      id: "painel",
      label: "Painel",
      description: "O que os indicadores mostram, com que frequência atualizam e os links do GLPI.",
      icon: <LayoutDashboard />,
    },
    {
      id: "avisos",
      label: "Avisos",
      description:
        "Envio de e-mail, clientes prioritários, cobrança de chamados, alertas automáticos e relatórios agendados.",
      icon: <BellRing />,
    },
    {
      id: "sistema",
      label: "Sistema",
      description: "Backup, restauração e migração.",
      icon: <HardDrive />,
    },
  ];

export function SettingsTab() {
  const { settingsSection: part, goTo } = useDashboard();
  const [alertDraft, setAlertDraft] = React.useState<AlertRule | null>(null);
  const current = PARTS.find((p) => p.id === part) ?? PARTS[0];
  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Partes das configurações"
        className="no-print flex gap-5 overflow-x-auto border-b [scrollbar-width:none]"
      >
        {PARTS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={p.id === current.id}
            onClick={() => goTo("settings", { settings: p.id })}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-2 border-b-2 pb-2.5 pt-1 text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4",
              p.id === current.id
                ? "border-brand font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {p.icon} {p.label}
          </button>
        ))}
      </div>
      <SectionTitle title={current.label} description={current.description} />
      {current.id === "dados" && (
        <>
          <CurrentSource />
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <JsonTicketsSection />
            <GlpiApiSection />
          </div>
          <TimeModeSection />
          <JsonSourcesSection />
          <CsvImportSection />
          <DbConnectionSection />
          <SqlSyncSection />
        </>
      )}
      {current.id === "painel" && (
        <>
          <RefreshSettings />
          <KpiSourcesSection />
        </>
      )}
      {current.id === "avisos" && (
        <>
          <MailSection />
          <PriorityClientsSection onCreateAlert={() => setAlertDraft(newPriorityAlertRule())} />
          <ChargeChannelsSection />
          <ChargeSettingsSection />
          <AlertsSection draft={alertDraft} />
          <ScheduleSection />
        </>
      )}
      {current.id === "sistema" && <BackupSection />}
    </div>
  );
}

function CurrentSource() {
  const { dataset, isSharedDataset } = useDashboard();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fonte atual das métricas automáticas</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <Info
          label="Origem"
          value={
            <Badge variant={dataset.source === "none" ? "warning" : "default"}>
              {SOURCE_LABELS[dataset.source]}
            </Badge>
          }
        />
        <Info label="Identificação" value={dataset.label ?? "—"} />
        <Info label="Chamados" value={fmtNumber(dataset.tickets.length)} />
        <Info label="Cobertura desde" value={fmtDateTime(dataset.coverageStart)} />
        <Info label="Última sincronização" value={fmtDateTime(dataset.syncedAt)} />
      </CardContent>
      {!isSharedDataset && (
        <CardContent>
          <Notice variant="warning">
            Nenhum chamado carregado. Use o PowerDash, a API do GLPI, um CSV ou o banco do GLPI.
          </Notice>
        </CardContent>
      )}
    </Card>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

function CsvImportSection() {
  const { isSharedDataset } = useDashboard();
  const save = useSaveDoc<Dataset>("dataset");
  const reset = useDeleteDoc("dataset");
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);

  const onFile = async (file: File) => {
    setBusy(true);
    try {
      const res = importTicketsFromCsv(await file.text(), file.name);
      if (!res.imported) throw new Error("Nenhuma linha válida encontrada.");
      await save.mutateAsync(res.dataset);
      await recordActivity("csv_import", file.name, {
        imported: res.imported,
        skipped: res.skipped,
      });
      toast.success(
        `${plural(res.imported, "chamado importado", "chamados importados")}.` +
          (res.skipped
            ? ` ${plural(res.skipped, "linha ignorada", "linhas ignoradas")} por abertura inválida.`
            : "") +
          (res.firstResponseDefaults
            ? ` ${res.firstResponseDefaults} com primeira resposta substituída por 30 min.`
            : ""),
      );
    } catch (e: any) {
      toast.error(e?.message ?? "Falha na importação.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileUp className="h-4 w-4 text-brand" /> Importação CSV
        </CardTitle>
        <CardDescription>
          Separador vírgula ou ponto e vírgula; colunas reconhecidas em português ou inglês.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>Obrigatória: coluna de abertura (ex.: “Data de abertura”, “Abertura”, “Opened”).</li>
          <li>
            Opcionais: ID, Título, Data de solução, Primeira resposta (min), Equipe, Técnico,
            Categoria, Cliente, Requerente, Prioridade, Tipo, Localização.
          </li>
          <li>
            Sem primeira resposta válida, usa-se 30 min. Campos vazios recebem rótulos como “Não
            atribuído” e “Sem categoria”.
          </li>
          <li>O CSV não carrega histórico de reabertura.</li>
        </ul>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
        />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? <Spinner /> : <FileUp />} Selecionar arquivo CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => setConfirmReset(true)}
            disabled={!isSharedDataset}
          >
            <RotateCcw /> Remover chamados carregados
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        destructive
        title="Remover os chamados carregados?"
        description="A lista de chamados compartilhada será apagada do painel (os painéis e configurações continuam). Carregue de novo pelo banco do GLPI, pela API ou por CSV."
        confirmLabel="Remover conjunto"
        onConfirm={() => reset.mutateAsync()}
      />
    </Card>
  );
}
