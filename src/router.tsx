import { createRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";

const RELOAD_FLAG = "pontestur.chunk-reload";

/**
 * Recuperação de falhas de módulos após atualização da aplicação: quando um
 * chunk antigo não existe mais, recarrega a página uma única vez.
 */
function installChunkRecovery() {
  if (typeof window === "undefined") return;
  window.addEventListener("vite:preloadError", (event) => {
    if (sessionStorage.getItem(RELOAD_FLAG)) return;
    event.preventDefault();
    sessionStorage.setItem(RELOAD_FLAG, "1");
    window.location.reload();
  });
  window.addEventListener("load", () =>
    setTimeout(() => sessionStorage.removeItem(RELOAD_FLAG), 10_000),
  );
}

export function getRouter() {
  installChunkRecovery();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
  });
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
