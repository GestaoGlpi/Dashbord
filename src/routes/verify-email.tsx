import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { CheckCircle2 } from "lucide-react";
import { BrandMark } from "@/components/dashboard/Brand";
import { Notice, Spinner } from "@/components/ui/misc";
import { verifyEmail } from "@/lib/access";

export const Route = createFileRoute("/verify-email")({
  ssr: false,
  validateSearch: z.object({ token: z.string().optional() }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const [state, setState] = useState<"loading" | "ok" | "error">(token ? "loading" : "error");
  const [message, setMessage] = useState(token ? "" : "Link incompleto.");
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    verifyEmail(token)
      .then(() => {
        setState("ok");
        setTimeout(() => void navigate({ to: "/dashboard" }), 1500);
      })
      .catch((e: any) => {
        setState("error");
        setMessage(e?.message ?? "Não foi possível confirmar.");
      });
  }, [token, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="surface w-full max-w-md space-y-6 p-7 text-center animate-scale-in">
        <BrandMark className="justify-center" />
        {state === "loading" && (
          <p className="flex items-center justify-center gap-2 text-muted-foreground">
            <Spinner /> Confirmando seu e-mail…
          </p>
        )}
        {state === "ok" && (
          <div className="space-y-2">
            <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
            <h1 className="text-xl font-semibold">E-mail confirmado</h1>
            <p className="text-sm text-muted-foreground">Abrindo o painel…</p>
          </div>
        )}
        {state === "error" && (
          <Notice variant="danger" title="Não foi possível confirmar">
            {message}{" "}
            <Link to="/auth" className="text-brand underline">
              Voltar para entrar
            </Link>
          </Notice>
        )}
      </div>
    </div>
  );
}
