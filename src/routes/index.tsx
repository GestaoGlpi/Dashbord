import { createFileRoute, redirect } from "@tanstack/react-router";
import { getCurrentUser } from "@/lib/access";

/** Entrada: direciona conforme a sessão. */
export const Route = createFileRoute("/")({
  ssr: false,
  beforeLoad: async () => {
    const user = await getCurrentUser();
    throw redirect({ to: user ? "/dashboard" : "/auth" });
  },
});
