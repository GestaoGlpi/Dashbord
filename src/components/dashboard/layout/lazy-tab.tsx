import * as React from "react";

/**
 * Tela do painel carregada só quando necessária. `preload` busca o código com antecedência:
 * se ele já chegou, a tela abre na hora, sem o estado de carregamento.
 */
export function lazyTab<P extends object = object>(load: () => Promise<React.ComponentType<P>>) {
  let ready: React.ComponentType<P> | null = null;
  let pending: Promise<React.ComponentType<P>> | null = null;
  const get = () => {
    pending ??= load().then(
      (c) => (ready = c),
      (e) => {
        pending = null; // falha de rede: permite tentar de novo
        throw e;
      },
    );
    return pending;
  };
  const Lazy = React.lazy(async () => ({ default: await get() }));
  function Tab(props: P) {
    // escolhido ao abrir a tela, para não trocar de componente com ela em uso
    const [View] = React.useState<React.ComponentType<P>>(
      () => ready ?? (Lazy as unknown as React.ComponentType<P>),
    );
    return <View {...props} />;
  }
  // só redesenha quando os dados que a própria tela usa mudam
  return Object.assign(React.memo(Tab), { preload: () => void get().catch(() => undefined) });
}

/** Executa quando o navegador estiver livre; devolve o cancelamento. */
export function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(fn, 1000);
  return () => clearTimeout(id);
}
