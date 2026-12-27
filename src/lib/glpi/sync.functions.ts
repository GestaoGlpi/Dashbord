import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { writeSetting } from "../server/db.server";
import {
  readSyncConfig,
  readSyncState,
  SYNC_CONFIG_KEY,
  type SqlSyncConfig,
} from "../server/glpi-sync.server";
import { syncDataset } from "../server/dataset-sync.server";

export const getSqlSyncConfigFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  return { config: readSyncConfig(), state: readSyncState() };
});

export const saveSqlSyncConfigFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      months: z.number().int().min(0).max(240),
      useGlpiSla: z.boolean(),
      tzOffset: z.string().regex(/^[+-]\d{2}:\d{2}$/, "Fuso no formato -03:00"),
      autoMinutes: z.union([
        z.literal(0),
        z.literal(5),
        z.literal(15),
        z.literal(30),
        z.literal(60),
      ]),
    }),
  )
  .handler(async ({ data }) => {
    requireUser("admin");
    writeSetting(SYNC_CONFIG_KEY, data satisfies SqlSyncConfig);
    return { ok: true as const };
  });

export const runSqlSyncFn = createServerFn({ method: "POST" })
  .validator(z.object({ mode: z.enum(["full", "incremental"]) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    return syncDataset("glpi-sql", data.mode, { id: me.id, label: me.label });
  });
