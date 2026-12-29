import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";

/**
 * Proteções enviadas ao navegador em toda resposta do servidor. A política de conteúdo só
 * vale na versão publicada: o servidor de desenvolvimento usa scripts próprios.
 */
const contentPolicy = (nonce: string) =>
  [
    "default-src 'self'",
    // scripts: só os do painel; os embutidos na página levam o código desta resposta
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // nenhum outro site pode abrir o painel dentro de uma moldura
    "frame-ancestors 'none'",
  ].join("; ");

const securityHeaders = createMiddleware().server(async ({ next, handlerType }) => {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const result = await next({ context: { nonce } });
  const { headers } = result.response;
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (import.meta.env.PROD) headers.set("Content-Security-Policy", contentPolicy(nonce));
  // dados do painel não ficam guardados no navegador nem em proxies
  if (handlerType === "serverFn") headers.set("Cache-Control", "no-store");
  return result;
});

/** Bloqueia chamadas às funções do servidor feitas por outros sites. */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeaders, csrf],
}));
