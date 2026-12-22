import * as React from "react";
import { useServerFn } from "@tanstack/react-start";
import { CloudDownload, FileUp, PlugZap, RefreshCcw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { useDeleteDoc, useSaveDoc } from "@/hooks/use-workspace";
import { importTicketsFromCsv } from "@/lib/glpi/csv";
import { testGlpiConnection } from "@/lib/glpi/glpi-api.functions";
import { fmtDateTime, fmtNumber } from "@/lib/glpi/metrics";
import {
  loadApiConfig,
  saveApiConfig,
  syncFromGlpi,
  type SyncMode,
  type SyncProgress,
} from "@/lib/glpi/sync";
import type { Dataset } from "@/lib/glpi/types";
import { recordActivity } from "@/lib/workspace";
import { AlertsSection } from "./AlertsSection";
import { BackupSection } from "./BackupSection";
import { ChargeSettingsSection } from "./charges/ChargeSettingsSection";
import { DbConnectionSection } from "./DbConnectionSection";
import { JsonSourcesSection } from "./JsonSourcesSection";
import { KpiSourcesSection } from "./KpiSourcesSection";
import { SqlSyncSection } from "./SqlSyncSection";
import { RefreshSettings } from "./RefreshSettings";
import { ScheduleSection } from "./ScheduleSection";
import { SectionTitle, useDashboard } from "./shared";

const SOURCE_LABELS: Record<Dataset["source"], string> = {
  none: "Nenhum chamado carregado",
  csv: "Importação CSV",
  "glpi-sql": "Banco do GLPI",
  "glpi-api": "API REST GLPI",
};

export function SettingsTab() {
  const { dataset, isSharedDataset } = useDashboard();
  return (
    <div className="space-y-6">
      <SectionTitle
        title="Configurações"
        description="Fontes de dados, conexões com o GLPI, atualização, relatórios, alertas e backup."
      />
      <nav className="no-print flex flex-wrap gap-1.5">
        {[
          ["sec-sql", "Conexão SQL"],
          ["sec-banco", "Indicadores do banco"],
          ["sec-outras", "CSV e API"],
          ["sec-json", "Fontes JSON"],
          ["sec-quadros", "Quadrados do resumo"],
          ["sec-atualizacao", "Atualização"],
          ["sec-relatorios", "Relatórios"],
          ["sec-alertas", "Alertas"],
          ["sec-cobranca", "Cobrança"],
          ["sec-backup", "Backup"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground transition hover:border-brand/50 hover:bg-brand-soft hover:text-brand"
          >
            {label}
          </a>
        ))}
      </nav>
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
              Nenhum chamado carregado. Conecte o banco do GLPI (Conexão SQL direta → Indicadores
              direto do banco do GLPI), sincronize a API ou importe um CSV.
            </Notice>
          </CardContent>
        )}
      </Card>
      <div id="sec-sql" className="scroll-mt-40">
        <DbConnectionSection />
      </div>
      <div className="scroll-mt-40">
        <SqlSyncSection />
      </div>
      <div id="sec-outras" className="grid scroll-mt-40 gap-6 xl:grid-cols-2">
        <CsvImportSection />
        <GlpiApiSection />
      </div>
      <div className="scroll-mt-40">
        <JsonSourcesSection />
      </div>
      <div className="scroll-mt-40">
        <KpiSourcesSection />
      </div>
      <div id="sec-atualizacao" className="scroll-mt-40">
        <RefreshSettings />
      </div>
      <div id="sec-relatorios" className="scroll-mt-40">
        <ScheduleSection />
      </div>
      <div className="scroll-mt-40">
        <AlertsSection />
      </div>
      <div id="sec-cobranca" className="scroll-mt-40">
        <ChargeSettingsSection />
      </div>
      <div className="scroll-mt-40">
        <BackupSection />
      </div>
    </div>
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
        `${res.imported} chamado(s) importado(s).` +
          (res.skipped ? ` ${res.skipped} linha(s) ignorada(s) por abertura inválida.` : "") +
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
            Categoria, Cliente, Requerente.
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

function GlpiApiSection() {
  const { dataset, isSharedDataset } = useDashboard();
  const test = useServerFn(testGlpiConnection);
  const save = useSaveDoc<Dataset>("dataset");
  const [cfg, setCfg] = React.useState(
    () => loadApiConfig() ?? { url: "", appToken: "", userToken: "" },
  );
  const [months, setMonths] = React.useState("12");
  const [busy, setBusy] = React.useState<null | "test" | "sync">(null);
  const [progress, setProgress] = React.useState<SyncProgress | null>(null);

  const persist = () => saveApiConfig(cfg.url && cfg.userToken ? cfg : null);

  const runTest = async () => {
    persist();
    setBusy("test");
    try {
      const r = await test({ data: cfg });
      toast.success(`Conexão OK — ${fmtNumber(r.totalTickets)} chamado(s) visíveis.`);
      await recordActivity("glpi_api_test", new URL(cfg.url).host, { ok: true });
    } catch (e: any) {
      toast.error(`Falha na conexão: ${e?.message ?? e}`);
      await recordActivity("glpi_api_test", cfg.url ? cfg.url.slice(0, 80) : null, { ok: false });
    } finally {
      setBusy(null);
    }
  };

  const runSync = async (mode: SyncMode) => {
    persist();
    setBusy("sync");
    setProgress({ loaded: 0, total: 0 });
    try {
      const current = isSharedDataset ? dataset : null;
      const { dataset: next, fetched } = await syncFromGlpi(cfg, mode, current, setProgress);
      await save.mutateAsync(next);
      await recordActivity("glpi_api_sync", next.label ?? null, { mode: mode.kind, fetched });
      toast.success(
        `${fmtNumber(fetched)} chamado(s) carregado(s). Total no conjunto: ${fmtNumber(next.tickets.length)}.`,
      );
    } catch (e: any) {
      toast.error(`Falha na sincronização: ${e?.message ?? e}`);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const ready = !!cfg.url && !!cfg.userToken;
  const canIncremental = isSharedDataset && dataset.source === "glpi-api" && !!dataset.syncedAt;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudDownload className="h-4 w-4 text-brand" /> API REST GLPI
        </CardTitle>
        <CardDescription>
          Carrega a lista de chamados das métricas automáticas. As requisições são feitas pelo
          servidor da aplicação; os dados desta conexão ficam guardados apenas neste navegador.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Field label="URL da API" hint="Normalmente termina em apirest.php">
          <Input
            value={cfg.url}
            placeholder="https://glpi.pontestur.com.br/apirest.php"
            onChange={(e) => setCfg({ ...cfg, url: e.target.value.trim() })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="App-Token (opcional)">
            <Input
              type="password"
              autoComplete="off"
              value={cfg.appToken ?? ""}
              onChange={(e) => setCfg({ ...cfg, appToken: e.target.value.trim() })}
            />
          </Field>
          <Field label="Token do usuário">
            <Input
              type="password"
              autoComplete="off"
              value={cfg.userToken}
              onChange={(e) => setCfg({ ...cfg, userToken: e.target.value.trim() })}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button variant="outline" onClick={runTest} disabled={!ready || !!busy}>
            {busy === "test" ? <Spinner /> : <PlugZap />} Testar conexão
          </Button>
          <Field label="Período">
            <Select
              value={months}
              onChange={setMonths}
              options={[
                { value: "6", label: "Últimos 6 meses" },
                { value: "12", label: "Últimos 12 meses" },
                { value: "24", label: "Últimos 24 meses" },
                { value: "36", label: "Últimos 36 meses" },
                { value: "60", label: "Últimos 60 meses" },
                { value: "all", label: "Todo o histórico" },
              ]}
            />
          </Field>
          <Button
            onClick={() =>
              runSync(
                months === "all" ? { kind: "all" } : { kind: "months", months: Number(months) },
              )
            }
            disabled={!ready || !!busy}
          >
            {busy === "sync" ? <Spinner /> : <CloudDownload />} Baixar chamados
          </Button>
          <Button
            variant="secondary"
            onClick={() => runSync({ kind: "incremental" })}
            disabled={!ready || !!busy || !canIncremental}
          >
            <RefreshCcw /> Somente novos/alterados
          </Button>
        </div>
        {progress && (
          <div className="space-y-1">
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-brand transition-all"
                style={{
                  width: progress.total
                    ? `${Math.min(100, (progress.loaded / progress.total) * 100)}%`
                    : "5%",
                }}
              />
            </div>
            <div className="text-xs text-muted-foreground">
              {fmtNumber(progress.loaded)} de {progress.total ? fmtNumber(progress.total) : "?"}{" "}
              chamado(s) — páginas de 500
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          O mapeamento atual não carrega histórico de reabertura. Primeira resposta não positiva é
          substituída por 30 min.
        </p>
      </CardContent>
    </Card>
  );
}
