import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/misc";
import { completePasswordReset, firstError, hasRecoverySession, resetSchema } from "@/lib/access";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const valid = hasRecoverySession();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const msg = firstError(resetSchema.safeParse({ password, confirm }));
    if (msg) return setError(msg);
    try {
      await completePasswordReset(password, confirm);
      toast.success("Senha alterada. Entre com a nova senha.");
      await navigate({ to: "/auth" });
    } catch (err: any) {
      setError(err?.message);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-6 p-6">
          <BrandMark />
          <h1 className="text-xl font-semibold">Definir nova senha</h1>
          {!valid ? (
            <Notice variant="danger" title="Sessão de recuperação inválida ou expirada">
              Solicite a recuperação novamente.{" "}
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
              <Button type="submit" className="w-full">
                Salvar nova senha
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
