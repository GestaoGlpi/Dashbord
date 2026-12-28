import type { ReactNode } from "react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
} from "@tanstack/react-router";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { THEME_BOOTSTRAP } from "@/hooks/use-theme";
import appCss from "@/styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Painel Executivo GLPI · PontesTur" },
      {
        name: "description",
        content: "Acompanhamento executivo do suporte técnico PontesTur a partir do GLPI.",
      },
      { name: "theme-color", content: "#2D6A2E" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Overpass:wght@500;600;700&family=JetBrains+Mono:wght@400;600&display=swap",
      },
    ],
    scripts: [{ children: THEME_BOOTSTRAP }],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-lg p-10 text-center">
      <h1 className="text-2xl font-semibold">Algo deu errado</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {(error as Error)?.message ?? "Erro inesperado."}
      </p>
      <button
        className="mt-6 rounded-md bg-brand px-4 py-2 text-sm text-white"
        onClick={() => window.location.reload()}
      >
        Recarregar
      </button>
    </div>
  ),
});

function NotFound() {
  return (
    <div className="mx-auto max-w-lg p-10 text-center">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="mt-2 text-sm text-muted-foreground">O endereço acessado não existe.</p>
      <Link to="/" className="mt-6 inline-block rounded-md bg-brand px-4 py-2 text-sm text-white">
        Voltar ao início
      </Link>
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <RootDocument>
      <QueryClientProvider client={queryClient}>
        <Outlet />
        <Toaster
          position="bottom-right"
          closeButton
          toastOptions={{
            // cores do próprio tema (claro/escuro); só o ícone indica a situação
            style: {
              borderRadius: 10,
              background: "var(--card)",
              color: "var(--foreground)",
              borderColor: "var(--border)",
              boxShadow: "var(--shadow-hover)",
            },
            classNames: {
              success: "[&_[data-icon]]:text-success",
              error: "[&_[data-icon]]:text-danger",
              warning: "[&_[data-icon]]:text-warning",
              closeButton: "!border-border !bg-card !text-muted-foreground",
            },
          }}
        />
      </QueryClientProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
