import { createFileRoute } from "@tanstack/react-router";
import { isCronAuthorized, runJobs } from "@/lib/server/jobs.server";

/**
 * Endereço chamado pelo serviço de agendamento (POST + Authorization: Bearer CRON_SECRET):
 * sincronização automática com o GLPI, relatórios agendados e alertas.
 */
export const Route = createFileRoute("/api/public/jobs/run")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isCronAuthorized(request.headers.get("authorization")))
          return Response.json({ error: "unauthorized" }, { status: 401 });
        try {
          return Response.json(await runJobs());
        } catch (e: any) {
          return Response.json({ error: e?.message ?? "erro" }, { status: 500 });
        }
      },
    },
  },
});
