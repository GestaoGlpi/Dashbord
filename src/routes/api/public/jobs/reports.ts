import { createFileRoute } from "@tanstack/react-router";
import { isCronAuthorized, runJobs } from "@/lib/server/jobs.server";

/** Mantido por compatibilidade: executa todas as tarefas agendadas. */
export const Route = createFileRoute("/api/public/jobs/reports")({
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
