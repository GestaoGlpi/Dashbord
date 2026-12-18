import { useEffect, useState } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { BarChart3, CheckCircle2, GitCompare, MailCheck, ShieldCheck, Tv } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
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
        <BrandHero />
        <div className="flex items-center justify-center p-6">
          <div className="w-full max-w-md space-y-6 text-center animate-slide-up">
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
      <BrandHero />
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-7 animate-slide-up">
          <BrandMark className="lg:hidden" />
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">
              {mode === "signin"
                ? "Bem-vindo de volta"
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

function BrandHero() {
  const features = [
    {
      icon: <BarChart3 />,
      title: "Painéis personalizáveis",
      text: "Métricas automáticas e consultas SQL ao GLPI.",
    },
    {
      icon: <CheckCircle2 />,
      title: "SLA do GLPI",
      text: "Prazos, reaberturas e alertas automáticos.",
    },
    {
      icon: <GitCompare />,
      title: "Comparação de períodos",
      text: "Semana, mês ou intervalos personalizados.",
    },
    { icon: <Tv />, title: "Modo TV", text: "Indicadores em tela cheia para a operação." },
  ];
  const bars = [42, 64, 51, 78, 69, 88, 74, 95];
  return (
    <div className="relative hidden overflow-hidden bg-sidebar p-12 text-white lg:flex lg:flex-col">
      <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[var(--chart-2)] opacity-20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -left-24 h-[460px] w-[460px] rounded-full bg-[var(--accent)] opacity-10 blur-3xl" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)",
          backgroundSize: "28px 28px",
        }}
      />
      <div className="relative flex items-center gap-3">
        <img src="/favicon.svg" alt="" className="h-11 w-11 rounded-xl shadow-lg shadow-black/40" />
        <div>
          <div className="font-display text-2xl font-bold">PontesTur</div>
          <div className="text-sm text-sidebar-muted">Painel Executivo GLPI</div>
        </div>
      </div>
      <div className="relative mt-auto space-y-8">
        <h2 className="max-w-lg text-4xl font-semibold leading-tight">
          O suporte técnico, <span className="text-[var(--chart-2)]">em números claros</span>.
        </h2>
        <div className="max-w-md rounded-2xl border border-white/10 bg-white/5 p-5 shadow-2xl backdrop-blur animate-slide-up">
          <div className="flex items-center justify-between text-xs text-sidebar-muted">
            <span>Dentro do SLA</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--chart-2)]/20 px-2 py-0.5 text-[var(--chart-2)]">
              <ShieldCheck className="h-3 w-3" /> +4,2 p.p.
            </span>
          </div>
          <div className="num mt-1 text-4xl font-semibold">92,4%</div>
          <div className="mt-4 flex h-20 items-end gap-2">
            {bars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-md bg-gradient-to-t from-[var(--brand)] to-[var(--chart-2)] animate-slide-up"
                style={{ height: `${h}%`, animationDelay: `${200 + i * 60}ms` }}
              />
            ))}
          </div>
          <p className="mt-2 text-[10px] text-sidebar-muted">Ilustração</p>
        </div>
        <div className="grid max-w-xl grid-cols-2 gap-4">
          {features.map((f) => (
            <div key={f.title} className="flex gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-[var(--chart-2)] [&_svg]:h-4 [&_svg]:w-4">
                {f.icon}
              </span>
              <div>
                <div className="text-sm font-medium">{f.title}</div>
                <div className="text-xs text-sidebar-muted">{f.text}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
