import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CloudDownload, PlugZap, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatCompanies, parseCompanies } from "@/lib/glpi/companies";
import {
  getGlpiApiFn,
  removeGlpiApiFn,
  saveGlpiApiFn,
  syncDatasetFn,
  testGlpiApiFn,
} from "@/lib/glpi/dataset.functions";
import { formatRoster, parseRoster, type ApiClientField } from "@/lib/glpi/glpi-mapping";
import { fmtNumber } from "@/lib/glpi/metrics";
import { useDashboard } from "../shared";
import { AutoMinutes, LastRun, type AutoMinutesValue } from "./AutoMinutes";

const EMPTY = {
  url: "",
  appToken: "",
  userToken: "",
  months: 24,
  useGlpiSla: true,
  autoMinutes: 15 as AutoMinutesValue,
  clientField: "client" as ApiClientField,
};

/** API REST do GLPI: chaves guardadas no servidor, que também faz a atualização automática. */
export function GlpiApiSection() {
  const qc = useQueryClient();
  const { dataset } = useDashboard();
  const get = useServerFn(getGlpiApiFn);
  const save = useServerFn(saveGlpiApiFn);
  const test = useServerFn(testGlpiApiFn);
  const sync = useServerFn(syncDatasetFn);
  const remove = useServerFn(removeGlpiApiFn);
  const [cfg, setCfg] = React.useState(EMPTY);
  const [roster, setRoster] = React.useState("");
  const [companies, setCompanies] = React.useState("");
  const [busy, setBusy] = React.useState<null | "test" | "save" | "sync">(null);
  const [confirm, setConfirm] = React.useState(false);
  const q = useQuery({
    queryKey: ["glpi-api"],
    queryFn: () => get(),
    retry: false,
    refetchInterval: busy === "sync" ? 1500 : false,
  });
  const saved = q.data?.config ?? null;
  const loaded = React.useRef(false);
  React.useEffect(() => {
    if (loaded.current || !q.data) return;
    loaded.current = true;
    if (q.data.config) {
      const { url, months, useGlpiSla, autoMinutes, clientField } = q.data.config;
      setCfg({ ...EMPTY, url, months, useGlpiSla, autoMinutes, clientField });
      setRoster(formatRoster(q.data.config.roster));
      setCompanies(formatCompanies(q.data.config.companies));
    }
  }, [q.data]);

  const act = async (kind: "test" | "save" | "sync", fn: () => Promise<string>) => {
    setBusy(kind);
    try {
      toast.success(await fn());
    } catch (e: any) {
      toast.error(e?.message ?? String(e));
    } finally {
      setBusy(null);
      await q.refetch();
    }
  };
  const persist = async () => {
    await save({
      data: { ...cfg, roster: parseRoster(roster), companies: parseCompanies(companies) },
    });
    // as chaves não ficam na tela depois de guardadas
    setCfg((c) => ({ ...c, appToken: "", userToken: "" }));
  };

  const ready = !!cfg.url && (!!cfg.userToken || !!saved?.hasUserToken);
  const progress = busy === "sync" ? q.data?.progress : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudDownload className="h-4 w-4 text-brand" /> API REST do GLPI
          {dataset.source === "glpi-api" ? (
            <Badge variant="success">Em uso</Badge>
          ) : (
            saved && <Badge variant="muted">Configurada</Badge>
          )}
        </CardTitle>
        <CardDescription>
          O servidor busca os chamados no GLPI. As chaves ficam guardadas só nele e não voltam para
          o navegador.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.error && <Notice variant="danger">{(q.error as Error).message}</Notice>}
        <Field label="URL da API" hint="Normalmente termina em apirest.php">
          <Input
            value={cfg.url}
            placeholder="https://pontestur.verdanadesk.com/apirest.php"
            onChange={(e) => setCfg({ ...cfg, url: e.target.value.trim() })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="App-Token" hint="Criado em Configurar → Geral → API, no GLPI.">
            <Input
              type="password"
              autoComplete="new-password"
              value={cfg.appToken}
              placeholder={saved?.hasAppToken ? "•••••••• (guardado)" : ""}
              onChange={(e) => setCfg({ ...cfg, appToken: e.target.value.trim() })}
            />
          </Field>
          <Field label="Token do usuário" hint="De um usuário que enxergue todos os chamados.">
            <Input
              type="password"
              autoComplete="new-password"
              value={cfg.userToken}
              placeholder={saved?.hasUserToken ? "•••••••• (guardado)" : ""}
              onChange={(e) => setCfg({ ...cfg, userToken: e.target.value.trim() })}
            />
          </Field>
          <Field label="Histórico">
            <Select
              value={String(cfg.months)}
              onChange={(v) => setCfg({ ...cfg, months: Number(v) })}
              options={[
                { value: "6", label: "Últimos 6 meses" },
                { value: "12", label: "Últimos 12 meses" },
                { value: "24", label: "Últimos 24 meses" },
                { value: "36", label: "Últimos 36 meses" },
                { value: "0", label: "Todo o histórico" },
              ]}
            />
          </Field>
          <AutoMinutes
            value={cfg.autoMinutes}
            onChange={(autoMinutes) => setCfg({ ...cfg, autoMinutes })}
          />
          <Field label="O cliente no GLPI é" hint="Ao mudar, clique em Carregar chamados.">
            <Select
              value={cfg.clientField}
              onChange={(v) => setCfg({ ...cfg, clientField: v as ApiClientField })}
              options={[
                { value: "client", label: "A entidade" },
                { value: "requester", label: "O solicitante" },
                { value: "company", label: "A empresa do solicitante (pelo e-mail)" },
              ]}
            />
          </Field>
        </div>
        {cfg.clientField === "company" && (
          <Field
            label="Nomes das empresas"
            hint="Só para corrigir um nome, um por linha: final do e-mail = Nome. Depois, clique em Carregar chamados."
          >
            <Textarea
              rows={3}
              value={companies}
              placeholder={"acmeturismo.com.br = Acme Turismo"}
              onChange={(e) => setCompanies(e.target.value)}
            />
          </Field>
        )}
        <Field
          label="Técnicos e equipes"
          hint="Um por linha: Nome completo = Equipe. Quem não estiver na lista fica fora do painel. Vazio = todos."
        >
          <Textarea
            rows={6}
            value={roster}
            placeholder={"Ana Souza = Sistemas\nBruno Reis = Infraestrutura"}
            onChange={(e) => setRoster(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={cfg.useGlpiSla}
            onCheckedChange={(useGlpiSla) => setCfg({ ...cfg, useGlpiSla })}
          />
          Usar o prazo do SLA do GLPI (sem prazo: 24 horas)
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!ready || !!busy}
            onClick={() =>
              act("test", async () => {
                const r = await test({ data: cfg });
                return `Conexão OK: ${fmtNumber(r.tickets)} chamados visíveis${
                  r.users ? "" : ". Sem acesso aos nomes dos usuários"
                }.`;
              })
            }
          >
            {busy === "test" ? <Spinner /> : <PlugZap />} Testar
          </Button>
          <Button
            variant="outline"
            disabled={!ready || !!busy}
            onClick={() => act("save", async () => (await persist(), "Configuração salva."))}
          >
            {busy === "save" ? <Spinner /> : <Save />} Salvar
          </Button>
          <Button
            disabled={!ready || !!busy}
            onClick={() =>
              act("sync", async () => {
                await persist();
                const r = await sync({ data: { source: "glpi-api", mode: "full" } });
                await qc.invalidateQueries({ queryKey: ["workspace"] });
                return `${fmtNumber(r.total)} chamados carregados.`;
              })
            }
          >
            {busy === "sync" ? <Spinner /> : <CloudDownload />} Carregar chamados
          </Button>
          {saved && (
            <Button
              variant="ghost"
              className="ml-auto text-muted-foreground"
              disabled={!!busy}
              onClick={() => setConfirm(true)}
            >
              <Trash2 /> Remover chaves
            </Button>
          )}
        </div>
        {progress && (
          <div className="space-y-1">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-brand transition-all"
                style={{
                  width: `${progress.total ? (progress.loaded / progress.total) * 100 : 3}%`,
                }}
              />
            </div>
            <p className="num text-xs text-muted-foreground">
              {progress.history && "Histórico: "}
              {fmtNumber(progress.loaded)} de {progress.total ? fmtNumber(progress.total) : "…"}
            </p>
          </div>
        )}
        <LastRun state={q.data?.state} />
      </CardContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        destructive
        title="Remover as chaves da API?"
        description="A atualização pela API para. Os chamados já carregados continuam no painel."
        confirmLabel="Remover"
        onConfirm={async () => {
          await remove();
          setCfg(EMPTY);
          await q.refetch();
        }}
      />
    </Card>
  );
}
