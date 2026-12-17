import { createFileRoute } from "@tanstack/react-router";
import { isCronAuthorized, processScheduledReports } from "@/lib/server/report-job.server";

/** Endereço técnico chamado pelo serviço de agendamento (POST + credencial de cron). */
export const Route = createFileRoute("/api/public/jobs/reports")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isCronAuthorized(request.headers.get("authorization"))) {
          return Response.json({ error: "unauthorized" }, { status: 401 });
        }
        try {
          return Response.json(await processScheduledReports());
        } catch (e: any) {
          return Response.json({ error: e?.message ?? "erro" }, { status: 500 });
        }
      },
    },
  },
});
