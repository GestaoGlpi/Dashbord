import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice, Spinner } from "@/components/ui/misc";
import { completePasswordReset, firstError, resetSchema } from "@/lib/access";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  validateSearch: z.object({ token: z.string().optional() }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { token } = Route.useSearch();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const msg = firstError(resetSchema.safeParse({ password, confirm }));
    if (msg) return setError(msg);
    setBusy(true);
    try {
      await completePasswordReset(token!, password, confirm);
      toast.success("Senha alterada. Entre com a nova senha.");
      await navigate({ to: "/auth" });
    } catch (err: any) {
      setError(err?.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="surface w-full max-w-md space-y-6 p-7 animate-scale-in">
        <BrandMark />
        <h1 className="text-xl font-semibold">Definir nova senha</h1>
        {!token ? (
          <Notice variant="danger" title="Link incompleto">
            Abra o link recebido por e-mail (ou fornecido pelo administrador).{" "}
            <Link to="/auth" className="text-brand underline">
              Voltar
            </Link>
          </Notice>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="pw">Nova senha</Label>
              <Input
                id="pw"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw2">Confirmar nova senha</Label>
              <Input
                id="pw2"
                type="password"
                autoComplete="new-password"
                maxLength={128}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            {error && (
              <p className="text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Spinner />} Salvar nova senha
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
