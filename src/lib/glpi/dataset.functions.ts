import { readTimeMode, TIME_MODE_SETTING } from "../server/local-db.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AUTO_MINUTES } from "./auto-minutes";
import { requireUser } from "../server/auth.server";
import { audit, deleteSetting, writeSetting } from "../server/db.server";
import {
  API_SETTING,
  apiProgress,
  readApiSettings,
  readApiState,
  testApi,
  type GlpiApiSettings,
} from "../server/glpi-api.server";
import {
  JSON_DATASET_SETTING,
  readJsonDatasetConfig,
  readJsonDatasetState,
  refreshDataset,
  syncDataset,
  type JsonDatasetConfig,
} from "../server/dataset-sync.server";

const auto = z.literal(AUTO_MINUTES);
const apiInput = z.object({
  url: z
    .string()
    .trim()
    .url("URL inválida.")
    .max(500)
    .refine((u) => /^https?:\/\//i.test(u), "Use HTTP ou HTTPS."),
  /** Vazio = manter a chave já guardada. */
  appToken: z.string().trim().max(200),
  userToken: z.string().trim().max(200),
  months: z.number().int().min(0).max(240),
  useGlpiSla: z.boolean(),
  autoMinutes: auto,
  clientField: z.enum(["client", "requester", "company"]).optional(),
  roster: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        team: z.string().trim().min(1).max(80),
      }),
    )
    .max(300)
    .optional(),
  companies: z
    .array(
      z.object({
        domain: z.string().trim().min(3).max(200),
        name: z.string().trim().min(1).max(120),
      }),
    )
    .max(1000)
    .optional(),
});

/** Completa as chaves não digitadas com as guardadas, só para o mesmo servidor do GLPI. */
function merged(data: z.output<typeof apiInput>): GlpiApiSettings {
  const saved = readApiSettings();
  const same = !!saved && new URL(saved.url).origin === new URL(data.url).origin;
  const next = {
    ...data,
    appToken: data.appToken || (same ? saved.appToken : ""),
    userToken: data.userToken || (same ? saved.userToken : ""),
  };
  if (!next.userToken) throw new Error("Informe o token do usuário.");
  return next;
}

export const getGlpiApiFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  const c = readApiSettings();
  return {
    config: c && {
      url: c.url,
      months: c.months,
      useGlpiSla: c.useGlpiSla,
      autoMinutes: c.autoMinutes,
      clientField: c.clientField ?? ("client" as const),
      roster: c.roster ?? [],
      companies: c.companies ?? [],
      hasAppToken: !!c.appToken,
      hasUserToken: !!c.userToken,
    },
    state: readApiState(),
    progress: apiProgress,
  };
});

export const saveGlpiApiFn = createServerFn({ method: "POST" })
  .validator(apiInput)
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    writeSetting(API_SETTING, merged(data));
    audit(me.id, me.label, "glpi_api_config", new URL(data.url).host);
    return { ok: true as const };
  });

export const removeGlpiApiFn = createServerFn({ method: "POST" }).handler(async () => {
  const me = requireUser("admin");
  deleteSetting(API_SETTING);
  audit(me.id, me.label, "glpi_api_removed", null);
  return { ok: true as const };
});

export const testGlpiApiFn = createServerFn({ method: "POST" })
  .validator(apiInput)
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const host = new URL(data.url).host;
    try {
      const r = await testApi(merged(data));
      audit(me.id, me.label, "glpi_api_test", host, { ok: true });
      return r;
    } catch (e) {
      audit(me.id, me.label, "glpi_api_test", host, { ok: false });
      throw e;
    }
  });

export const getJsonDatasetFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  return { config: readJsonDatasetConfig(), state: readJsonDatasetState() };
});

export const saveJsonDatasetFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      sourceId: z.string().max(100).nullable(),
      autoMinutes: auto,
      clientField: z.enum(["client", "location", "requester"]).optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireUser("admin");
    writeSetting(JSON_DATASET_SETTING, data satisfies JsonDatasetConfig);
    return { ok: true as const };
  });

/** Carrega os chamados de uma origem escolhida em Configurações. */
export const syncDatasetFn = createServerFn({ method: "POST" })
  .validator(
    z.object({ source: z.enum(["glpi-api", "json"]), mode: z.enum(["full", "incremental"]) }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    return syncDataset(data.source, data.mode, { id: me.id, label: me.label });
  });

/** Botão Sincronizar e atualização automática do navegador. */
export const refreshDatasetFn = createServerFn({ method: "POST" })
  .validator(z.object({ force: z.boolean() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    return refreshDataset({ id: me.id, label: me.label }, data.force);
  });

/** Regra de tempo dos painéis prontos e das consultas. */
export const getTimeModeFn = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  return { mode: readTimeMode() };
});

export const saveTimeModeFn = createServerFn({ method: "POST" })
  .validator(z.object({ mode: z.enum(["powerdash", "uteis", "corridas"]) }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    writeSetting(TIME_MODE_SETTING, data.mode);
    audit(me.id, me.label, "time_mode", data.mode);
    return { ok: true as const };
  });
