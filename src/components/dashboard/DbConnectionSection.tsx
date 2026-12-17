import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Database, PlugZap, Save } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { getSqlConfig, saveSqlConfig, testSqlConnection } from "@/lib/glpi/sql.functions";
import { fmtDateTime, fmtNumber } from "@/lib/glpi/metrics";
import { recordActivity } from "@/lib/workspace";

/** Conexão SQL direta (MySQL/MariaDB) ao banco GLPI — separada da lista de chamados. */
export function DbConnectionSection() {
  const qc = useQueryClient();
  const get = useServerFn(getSqlConfig);
  const save = useServerFn(saveSqlConfig);
  const test = useServerFn(testSqlConnection);
  const q = useQuery({ queryKey: ["sql-config"], queryFn: () => get(), retry: false });
  const [form, setForm] = React.useState({
    host: "",
    port: "3306",
    database: "glpi",
    username: "",
    password: "",
  });
  const [busy, setBusy] = React.useState<null | "save" | "test">(null);

  React.useEffect(() => {
    const d = q.data;
    if (d?.configured) {
      setForm((f) => ({
        ...f,
        host: d.host,
        port: String(d.port),
        database: d.database,
        username: d.username,
        password: "",
      }));
    }
  }, [q.data]);

  const payload = () => ({
    host: form.host,
    port: Number(form.port) || 3306,
    database: form.database,
    username: form.username,
    password: form.password,
  });

  const onSave = async () => {
    setBusy("save");
    try {
      await save({ data: payload() });
      await recordActivity("sql_config_updated", form.host);
      toast.success("Conexão SQL salva.");
      setForm((f) => ({ ...f, password: "" }));
      await qc.invalidateQueries({ queryKey: ["sql-config"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar.");
    } finally {
      setBusy(null);
    }
  };

  const onTest = async () => {
    setBusy("test");
    try {
      const r = await test({ data: form.host ? payload() : null });
      toast.success(`Conexão OK — ${fmtNumber(r.tickets)} registro(s) em glpi_tickets.`);
      await recordActivity("sql_test", form.host, { ok: true });
    } catch (e: any) {
      toast.error(`Falha: ${e?.message ?? e}`);
      await recordActivity("sql_test", form.host, { ok: false });
    } finally {
      setBusy(null);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="h-4 w-4 text-brand" /> Conexão SQL direta ao banco GLPI
          {q.data?.configured ? (
            <Badge variant="success">Configurada</Badge>
          ) : (
            <Badge variant="muted">Não configurada</Badge>
          )}
        </CardTitle>
        <CardDescription>
          Usada apenas pelos gráficos de Consulta SQL. Não substitui a origem das métricas
          automáticas (exemplo/CSV/API). Use um usuário com permissão somente de leitura e restrinja
          o acesso de rede ao servidor da aplicação — não abra o banco para toda a internet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.error && <Notice variant="danger">{(q.error as Error).message}</Notice>}
        <div className="grid gap-3 md:grid-cols-5">
          <Field label="Host" className="md:col-span-2">
            <Input value={form.host} onChange={set("host")} placeholder="10.0.0.10" />
          </Field>
          <Field label="Porta">
            <Input value={form.port} onChange={set("port")} inputMode="numeric" />
          </Field>
          <Field label="Banco">
            <Input value={form.database} onChange={set("database")} />
          </Field>
          <Field label="Usuário de leitura">
            <Input value={form.username} onChange={set("username")} autoComplete="off" />
          </Field>
          <Field
            label="Senha"
            className="md:col-span-2"
            hint={
              q.data?.configured && q.data.hasPassword
                ? "Deixe em branco para manter a senha salva."
                : undefined
            }
          >
            <Input
              type="password"
              value={form.password}
              onChange={set("password")}
              autoComplete="new-password"
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={onTest}
            disabled={!!busy || (!form.host && !q.data?.configured)}
          >
            {busy === "test" ? <Spinner /> : <PlugZap />} Testar conexão
          </Button>
          <Button onClick={onSave} disabled={!!busy || !form.host || !form.username}>
            {busy === "save" ? <Spinner /> : <Save />} Salvar conexão
          </Button>
          {q.data?.configured && (
            <span className="text-xs text-muted-foreground">
              Atualizada em {fmtDateTime(q.data.updatedAt)}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Fase atual sem banco da aplicação: a configuração fica em arquivo privado no servidor (
          <code>.data/glpi-db.json</code>) e a senha nunca é devolvida à tela.
        </p>
      </CardContent>
    </Card>
  );
}
