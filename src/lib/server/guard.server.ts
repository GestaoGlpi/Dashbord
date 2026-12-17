/**
 * Proteção das funções de servidor enquanto não há banco/autenticação no servidor.
 *
 * Em desenvolvimento (bun run dev) as chamadas são aceitas. Em produção, só são
 * aceitas se ALLOW_UNAUTHENTICATED_SERVER_FUNCTIONS=true — o que NÃO deve ser
 * feito em ambiente público. Com o banco integrado, substituir por verificação
 * de sessão e papel (administrador/visualizador).
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- o papel será verificado com o banco integrado
export function assertServerAccess(_requirement: "admin" | "viewer" = "admin") {
  const dev = process.env.NODE_ENV !== "production";
  if (dev || process.env.ALLOW_UNAUTHENTICATED_SERVER_FUNCTIONS === "true") return;
  throw new Error(
    "Funções de servidor bloqueadas: a autenticação no servidor depende da integração com o banco de dados.",
  );
}
