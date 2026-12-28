import { useEffect, useState } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { MailCheck, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
import { BridgeHero } from "@/components/login/BridgeHero";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented, Spinner } from "@/components/ui/misc";
import {
  emailInDomains,
  emailSchema,
  fetchAuthConfig,
  firstError,
  getCurrentUser,
  requestPasswordRecovery,
  resendVerification,
  signIn,
  signInSchema,
  signUp,
  signUpSchema,
} from "@/lib/access";

export const Route = createFileRoute("/auth")({
  ssr: false,
  beforeLoad: async () => {
    if (await getCurrentUser(true)) throw redirect({ to: "/dashboard" });
  },
  component: AuthPage,
});

type Mode = "signin" | "signup" | "recover" | "verify";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [domains, setDomains] = useState<string[]>([]);
  const [mailConfigured, setMailConfigured] = useState(true);

  useEffect(() => {
    fetchAuthConfig()
      .then((c) => {
        setDomains(c.allowedDomains);
        setMailConfigured(c.mailConfigured);
      })
      .catch(() => undefined);
  }, []);

  const domainText = domains.map((d) => `@${d}`).join(" ou ");
  const wrongDomain =
    !!email.includes("@") &&
    domains.length > 0 &&
    !emailInDomains(email, domains) &&
    mode !== "recover";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const check =
      mode === "signup"
        ? signUpSchema.safeParse({ name, email, password })
        : mode === "signin"
          ? signInSchema.safeParse({ email, password })
          : emailSchema.safeParse(email);
    const msg = firstError(check);
    if (msg) return setError(msg);
    if (wrongDomain) return setError(`Acesso restrito a e-mails ${domainText}.`);
    setBusy(true);
    try {
      if (mode === "signup") {
        const r = await signUp({ name, email, password });
        if (r.status === "verify") {
          setMode("verify");
          setPassword("");
        } else {
          toast.success("Conta criada.");
          await navigate({ to: "/dashboard" });
        }
      } else if (mode === "signin") {
        const r = await signIn({ email, password });
        if (r.status === "verify") setMode("verify");
        else await navigate({ to: "/dashboard" });
      } else if (mode === "recover") {
        const r = await requestPasswordRecovery(email);
        if (r.mail)
          toast.success(
            "Se o e-mail estiver cadastrado, você receberá um link para definir uma nova senha.",
          );
        else
          setError(
            "O envio de e-mail não está configurado. Peça a um administrador o link de redefinição (tela Usuários).",
          );
      }
    } catch (err: any) {
      setError(err?.message ?? "Não foi possível concluir.");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "verify") {
    return (
      <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
        <BridgeHero />
        <div className="flex items-center justify-center p-6">
          <div className="w-full max-w-md space-y-6 text-center">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-soft text-brand">
              <MailCheck className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold">Confirme seu e-mail</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Enviamos um link de confirmação para <b className="text-foreground">{email}</b>.
                Abra o link para ativar sua conta. Ele vale por 48 horas.
              </p>
            </div>
            <Button
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await resendVerification(email);
                  toast.success("Link reenviado.");
                } catch (e: any) {
                  toast.error(e?.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Reenviar link
            </Button>
            <button
              className="text-sm text-brand hover:underline"
              onClick={() => setMode("signin")}
            >
              Voltar para entrar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <BridgeHero />
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-7">
          <BrandMark className="lg:hidden" />
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">
              {mode === "signin"
                ? "Entrar no painel"
                : mode === "signup"
                  ? "Crie sua conta"
                  : "Recuperar senha"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === "signin"
                ? "Entre para acompanhar os indicadores do suporte."
                : mode === "signup"
                  ? `Use seu e-mail corporativo${domainText ? ` (${domainText})` : ""}.`
                  : mailConfigured
                    ? "Informe o e-mail da sua conta; enviaremos um link para definir uma nova senha."
                    : "Informe o e-mail da sua conta."}
            </p>
          </div>
          {mode !== "recover" && (
            <Segmented
              className="grid w-full grid-cols-2"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError(null);
              }}
              options={[
                { value: "signin", label: <span className="w-full text-center">Entrar</span> },
                { value: "signup", label: <span className="w-full text-center">Criar conta</span> },
              ]}
            />
          )}
          <form onSubmit={submit} className="space-y-4" noValidate>
            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="name">Nome</Label>
                <Input
                  id="name"
                  className="h-11"
                  autoComplete="name"
                  value={name}
                  maxLength={120}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail corporativo</Label>
              <Input
                id="email"
                className="h-11"
                type="email"
                autoComplete="email"
                placeholder={domains[0] ? `nome.sobrenome@${domains[0]}` : "voce@empresa.com.br"}
                value={email}
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={wrongDomain}
              />
              {wrongDomain && (
                <p className="text-xs text-danger">Apenas e-mails {domainText} têm acesso.</p>
              )}
            </div>
            {(mode === "signin" || mode === "signup") && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Senha</Label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      className="text-xs text-brand hover:underline"
                      onClick={() => setMode("recover")}
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <Input
                  id="password"
                  className="h-11"
                  type="password"
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  value={password}
                  maxLength={128}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {mode === "signup" && <PasswordStrength value={password} />}
              </div>
            )}
            {error && (
              <p
                className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger animate-scale-in"
                role="alert"
              >
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy && <Spinner />}
              {mode === "signin" ? "Entrar" : mode === "signup" ? "Criar conta" : "Enviar link"}
            </Button>
            {mode === "recover" && (
              <button
                type="button"
                className="w-full text-center text-sm text-brand hover:underline"
                onClick={() => setMode("signin")}
              >
                Voltar para entrar
              </button>
            )}
          </form>
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" /> Acesso restrito a colaboradores
            {domainText ? ` (${domainText})` : ""}.
          </p>
        </div>
      </div>
    </div>
  );
}

function PasswordStrength({ value }: { value: string }) {
  const score = [
    value.length >= 8,
    value.length >= 12,
    /[A-Z]/.test(value) && /[a-z]/.test(value),
    /\d/.test(value),
    /[^A-Za-z0-9]/.test(value),
  ].filter(Boolean).length;
  const labels = ["Muito fraca", "Fraca", "Razoável", "Boa", "Forte", "Excelente"];
  const colors = [
    "var(--danger)",
    "var(--danger)",
    "var(--warning)",
    "var(--warning)",
    "var(--success)",
    "var(--success)",
  ];
  return (
    <div className="space-y-1 pt-1">
      <div className="flex gap-1">
        {Array.from({ length: 5 }).map((_, i) => (
          <span
            key={i}
            className="h-1 flex-1 rounded-full bg-muted transition-colors duration-300"
            style={i < score ? { background: colors[score] } : undefined}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {value ? labels[score] : "De 8 a 128 caracteres."}
      </p>
    </div>
  );
}
