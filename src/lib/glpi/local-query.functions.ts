import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { readDoc } from "../server/db.server";
import { ensureLocalDb, runLocalQuery } from "../server/local-db.server";
import { findAccessibleWidget } from "../server/widgets.server";
import { LOCAL_MAX_SQL, queryScope, type SavedQuery } from "./local-sql";
import { paramsInput } from "./params-schema";
import { readyQuery } from "./ready-panels";

export const getLocalInfoFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  return ensureLocalDb();
});

/** Consulta livre na cópia local — só administradores. */
export const runLocalQueryFn = createServerFn({ method: "POST" })
  .validator(z.object({ sql: z.string().max(LOCAL_MAX_SQL), params: paramsInput }))
  .handler(async ({ data }) => {
    requireUser("admin");
    return runLocalQuery(data.sql, data.params ?? {});
  });

/** Consulta salva usada em um painel: quem vê o painel vê o resultado, sem enviar SQL. */
export const runQueryWidgetFn = createServerFn({ method: "POST" })
  .validator(
    z.object({ panelId: z.string().max(100), widgetId: z.string().max(100), params: paramsInput }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("viewer");
    const w = findAccessibleWidget(me, data.panelId, data.widgetId);
    if (w.kind !== "query") throw new Error("Este gráfico não usa uma consulta salva.");
    const ready = readyQuery(w.queryId);
    const saved =
      ready ??
      readDoc<{ items: SavedQuery[] }>("local_queries")?.data?.items?.find(
        (q) => q.id === w.queryId,
      );
    if (!saved) throw new Error("A consulta deste gráfico foi excluída.");
    const r = await runLocalQuery(saved.sql, data.params ?? {});
    return {
      ...r,
      scope: queryScope(saved.sql),
      /** A origem não traz um dado de que a análise precisa. */
      missing: ready?.needs && !ensureLocalDb().has[ready.needs] ? ready.needs : null,
    };
  });
