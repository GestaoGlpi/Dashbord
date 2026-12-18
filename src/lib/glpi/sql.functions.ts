import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { audit, readSetting, writeSetting } from "../server/db.server";
import {
  connectGlpi,
  GLPI_DB_SETTING,
  runReadOnly,
  type GlpiDbConfig,
  type SqlResult,
} from "../server/glpi-sql.server";
import { findAccessibleWidget } from "../server/widgets.server";
import { bindParams } from "./sql-params";
import { SQL_QUERY_TIMEOUT_MS } from "./sql-guard";

export type { SqlCell, SqlResult } from "../server/glpi-sql.server";

const configInput = z.object({
  host: z.string().trim().min(1, "Informe o host.").max(255),
  port: z.number().int().min(1).max(65535),
  database: z.string().trim().min(1, "Informe o banco.").max(64),
  username: z.string().trim().min(1, "Informe o usuário.").max(80),
  /** Vazio = manter a senha salva. */
  password: z.string().max(200).optional().default(""),
});

const paramsInput = z
  .object({
    inicio: z.string().max(30).nullable(),
    fim: z.string().max(30).nullable(),
    equipe: z.string().max(200).nullable(),
    cliente: z.string().max(200).nullable(),
  })
  .partial()
  .optional();

/** Lê a configuração para a tela — a senha nunca é retornada. */
export const getSqlConfig = createServerFn({ method: "GET" }).handler(async () => {
  requireUser("admin");
  const cfg = readSetting<GlpiDbConfig>(GLPI_DB_SETTING);
  if (!cfg) return { configured: false as const };
  return {
    configured: true as const,
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    username: cfg.username,
    hasPassword: !!cfg.password,
    updatedAt: cfg.updatedAt,
  };
});

export const saveSqlConfig = createServerFn({ method: "POST" })
  .validator(configInput)
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const current = readSetting<GlpiDbConfig>(GLPI_DB_SETTING);
    const password = data.password || current?.password;
    if (!password) throw new Error("Informe a senha.");
    writeSetting(GLPI_DB_SETTING, {
      ...data,
      password,
      updatedAt: new Date().toISOString(),
    } satisfies GlpiDbConfig);
    audit(me.id, me.label, "sql_config_updated", data.host);
    return { ok: true as const };
  });

/** Testa a conexão (dados informados ou salvos) contando registros de glpi_tickets. */
export const testSqlConnection = createServerFn({ method: "POST" })
  .validator(configInput.nullable())
  .handler(async ({ data }) => {
    requireUser("admin");
    const saved = readSetting<GlpiDbConfig>(GLPI_DB_SETTING);
    const cfg = data ? { ...data, password: data.password || saved?.password || "" } : saved;
    if (!cfg) throw new Error("Conexão SQL não configurada.");
    const conn = await connectGlpi(cfg);
    try {
      const [rows] = await conn.query({
        sql: "SELECT COUNT(*) AS total FROM glpi_tickets",
        timeout: SQL_QUERY_TIMEOUT_MS,
      });
      return { ok: true as const, tickets: Number((rows as any[])[0]?.total ?? 0) };
    } finally {
      await conn.end().catch(() => undefined);
    }
  });

/** Prévia de SQL livre — somente administradores. */
export const runReadOnlySql = createServerFn({ method: "POST" })
  .validator(z.object({ sql: z.string().max(20_000), params: paramsInput }))
  .handler(async ({ data }): Promise<SqlResult> => {
    requireUser("admin");
    const bound = bindParams(data.sql, data.params ?? {});
    return runReadOnly(bound.sql, bound.values);
  });

/** Executa a SQL salva de um gráfico (qualquer usuário com acesso ao painel). */
export const runWidgetSql = createServerFn({ method: "POST" })
  .validator(
    z.object({ panelId: z.string().max(100), widgetId: z.string().max(100), params: paramsInput }),
  )
  .handler(async ({ data }): Promise<SqlResult> => {
    const me = requireUser("viewer");
    const widget = findAccessibleWidget(me, data.panelId, data.widgetId);
    if (widget.kind !== "sql") throw new Error("Este gráfico não é uma consulta SQL.");
    const bound = bindParams(widget.sql, data.params ?? {});
    return runReadOnly(bound.sql, bound.values);
  });
