import { useCallback, useEffect, useState } from "react";
import { getCurrentUser, onAuthChange, type CurrentUser } from "@/lib/access";

/** Conta e papel de acesso atuais, com nova verificação periódica a cada 30 s. */
export function useAccess() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const next = await getCurrentUser();
      // mesma conta: mantém o objeto, para a verificação periódica não redesenhar o painel
      setUser((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    } catch {
      // falha de rede: mantém a conta atual e tenta de novo na próxima verificação
      // (o servidor continua validando a sessão em cada operação)
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = onAuthChange(() => void refresh());
    const timer = setInterval(() => {
      // aba em segundo plano: verifica de novo só ao voltar
      if (document.visibilityState !== "hidden") void refresh();
    }, 30_000);
    const onStorage = (e: StorageEvent) => e.key === "pontestur.session" && void refresh();
    window.addEventListener("storage", onStorage);
    return () => {
      off();
      clearInterval(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  return { user, loading, refresh, isAdmin: user?.role === "admin", hasAccess: !!user?.role };
}
