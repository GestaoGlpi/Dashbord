import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { Select } from "@/components/ui/select";
import { MAIL_PROVIDERS, type MailProvider } from "@/lib/mail-providers";
import { getMailSettingsFn, removeMailSettingsFn, saveMailSettingsFn } from "@/lib/mail.functions";

const PASSWORD_HELP: Record<MailProvider, React.ReactNode> = {
  google: (
    <>
      Não é a senha normal: ative a verificação em duas etapas e crie uma{" "}
      <a
        className="font-medium text-brand underline underline-offset-2"
        href="https://myaccount.google.com/apppasswords"
        target="_blank"
        rel="noreferrer"
      >
        senha de app
      </a>
      .
    </>
  ),
  microsoft: "A TI precisa liberar o “SMTP autenticado” para esta conta no Microsoft 365.",
  outro: "A mesma do e-mail, na maioria dos provedores.",
};

const EMPTY = {
  provider: "google" as MailProvider,
  host: "",
  port: "587",
  email: "",
  user: "",
  pass: "",
  testTo: "",
};

/** Configurações → Avisos → Envio de e-mail: conta que envia confirmações, relatórios e alertas. */
export function MailSection() {
  const qc = useQueryClient();
  const get = useServerFn(getMailSettingsFn);
  const save = useServerFn(saveMailSettingsFn);
  const remove = useServerFn(removeMailSettingsFn);
  const q = useQuery({ queryKey: ["mail-settings"], queryFn: () => get(), retry: false });
  const [form, setForm] = React.useState(EMPTY);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);

  React.useEffect(() => {
    if (!q.data) return;
    const s = q.data.settings;
    setForm({
      ...EMPTY,
      ...(s && {
        provider: s.provider,
        host: s.host,
        port: String(s.port),
        email: s.email,
        user: s.user,
      }),
      testTo: q.data.testTo,
    });
  }, [q.data]);

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["mail-settings"] }),
      qc.invalidateQueries({ queryKey: ["mail-status"] }),
    ]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save({ data: { ...form, port: Number(form.port) || 587 } });
      toast.success(`E-mail ativado. Teste enviado para ${form.testTo}.`, {
        description: "Se não chegar em alguns minutos, olhe o spam.",
      });
      await refresh();
    } catch (err: any) {
      setError(err?.message ?? String(err));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });
  const saved = q.data?.settings;
  const source = q.data?.source;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <Mail className="h-4 w-4 text-brand" /> Envio de e-mail
          {source === "painel" && <Badge variant="success">Ativo · {saved?.email}</Badge>}
          {source === "servidor" && <Badge variant="success">Definido no servidor</Badge>}
          {source === "teste" && <Badge variant="warning">Caixa de teste</Badge>}
          {source === "nenhum" && <Badge variant="muted">Não configurado</Badge>}
        </CardTitle>
        <CardDescription>
          Conta que envia confirmação de cadastro, recuperação de senha, relatórios e alertas.
          {source === "teste" &&
            " Hoje nada chega às pessoas: os e-mails ficam em http://localhost:8025."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {q.error ? (
          <Notice variant="danger">{(q.error as Error).message}</Notice>
        ) : q.isLoading ? (
          <Spinner />
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Field label="Provedor">
                <Select
                  value={form.provider}
                  onChange={(provider) => setForm({ ...form, provider })}
                  options={(Object.keys(MAIL_PROVIDERS) as MailProvider[]).map((value) => ({
                    value,
                    label: MAIL_PROVIDERS[value].label,
                  }))}
                />
              </Field>
              <Field label="E-mail da conta">
                <Input
                  type="email"
                  required
                  value={form.email}
                  onChange={set("email")}
                  placeholder="painel@pontestur.com.br"
                  autoComplete="off"
                />
              </Field>
              <Field
                label="Senha"
                hint={
                  saved?.hasPassword
                    ? "Deixe em branco para manter a senha salva."
                    : PASSWORD_HELP[form.provider]
                }
              >
                <Input
                  type="password"
                  value={form.pass}
                  onChange={set("pass")}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Enviar o teste para">
                <Input type="email" required value={form.testTo} onChange={set("testTo")} />
              </Field>
              {form.provider === "outro" && (
                <>
                  <Field label="Servidor (SMTP)" hint="O provedor informa, junto com a porta.">
                    <Input
                      required
                      value={form.host}
                      onChange={set("host")}
                      placeholder="smtp.provedor.com.br"
                      spellCheck={false}
                    />
                  </Field>
                  <Field label="Porta" hint="Quase sempre 587 ou 465.">
                    <Input required value={form.port} onChange={set("port")} inputMode="numeric" />
                  </Field>
                  <Field label="Usuário (opcional)" hint="Só se for diferente do e-mail.">
                    <Input value={form.user} onChange={set("user")} autoComplete="off" />
                  </Field>
                </>
              )}
            </div>
            {error && (
              <Notice variant="danger" title="O teste falhou e nada foi salvo">
                {error}
              </Notice>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={busy}>
                {busy ? <Spinner /> : <Send />} Testar e salvar
              </Button>
              {saved && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirming(true)}
                >
                  Desativar
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              A senha fica só no servidor e nunca volta para a tela.
              {q.data?.localLinks &&
                " Os links dos e-mails só abrem neste computador, porque o endereço do painel é localhost."}
            </p>
          </form>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Desativar este e-mail?"
        description="A conta e a senha salvas serão apagadas, e o painel volta à configuração do servidor."
        confirmLabel="Desativar"
        onConfirm={async () => {
          try {
            await remove();
            await refresh();
            toast.success("E-mail desativado.");
          } catch (err: any) {
            toast.error(err?.message ?? String(err));
          }
        }}
      />
    </Card>
  );
}
