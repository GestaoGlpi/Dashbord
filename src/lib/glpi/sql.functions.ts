import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readJson, writeJson } from "../server/file-store.server";
import { assertServerAccess } from "../server/guard.server";
import {
  SQL_CONNECT_TIMEOUT_MS,
  SQL_MAX_ROWS,
  SQL_QUERY_TIMEOUT_MS,
  validateReadOnlySql,
} from "./sql-guard";

/**
 * Conexão SQL direta (MySQL/MariaDB) ao banco GLPI, somente leitura.
 * Integração separada da sincronização da lista de chamados.
 *
 * Fase atual: configuração guardada em arquivo privado do servidor (.data/glpi-db.json).
 * Com o banco integrado, migrar para a tabela privada de configuração.
 */

interface DbConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  updatedAt: string;
}

const CONFIG_FILE = "glpi-db";

const configInput = z.object({
  host: z.string().trim().min(1, "Informe o host.").max(255),
  port: z.number().int().min(1).max(65535),
  database: z.string().trim().min(1, "Informe o banco.").max(64),
  username: z.string().trim().min(1, "Informe o usuário.").max(80),
  /** Vazio = manter a senha salva. */
  password: z.string().max(200).optional().default(""),
});

async function connect(cfg: Omit<DbConfig, "updatedAt">) {
  const mysql = await import("mysql2/promise");
  return mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.username,
    password: cfg.password,
    connectTimeout: SQL_CONNECT_TIMEOUT_MS,
    multipleStatements: false,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
}

async function loadConfig(): Promise<DbConfig> {
  const cfg = await readJson<DbConfig>(CONFIG_FILE);
  if (!cfg) throw new Error("Conexão SQL não configurada.");
  return cfg;
}

/** Lê a configuração para a tela — a senha nunca é retornada. */
export const getSqlConfig = createServerFn({ method: "GET" }).handler(async () => {
  assertServerAccess("admin");
  const cfg = await readJson<DbConfig>(CONFIG_FILE);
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
    assertServerAccess("admin");
    const current = await readJson<DbConfig>(CONFIG_FILE);
    const password = data.password || current?.password;
    if (!password) throw new Error("Informe a senha.");
    await writeJson(CONFIG_FILE, {
      ...data,
      password,
      updatedAt: new Date().toISOString(),
    } satisfies DbConfig);
    return { ok: true as const };
  });

/** Testa a conexão (dados informados ou salvos) contando registros de glpi_tickets. */
export const testSqlConnection = createServerFn({ method: "POST" })
  .validator(configInput.nullable())
  .handler(async ({ data }) => {
    assertServerAccess("admin");
    const saved = await readJson<DbConfig>(CONFIG_FILE);
    const cfg = data
      ? { ...data, password: data.password || saved?.password || "" }
      : await loadConfig();
    const conn = await connect(cfg);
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

export type SqlCell = string | number | boolean | null;

export interface SqlResult {
  columns: string[];
  rows: Record<string, SqlCell>[];
  /** true quando o resultado foi cortado em SQL_MAX_ROWS. */
  truncated: boolean;
  totalRows: number;
  elapsedMs: number;
}

/**
 * Executa uma consulta de leitura. Uma única consulta, iniciando com SELECT/WITH,
 * em transação READ ONLY, com timeout de 30 s e retorno de até 1.000 linhas.
 * O limite é aplicado ao resultado retornado — não é um LIMIT acrescentado à SQL.
 */
export const runReadOnlySql = createServerFn({ method: "POST" })
  .validator(z.object({ sql: z.string().max(20_000) }))
  .handler(async ({ data }): Promise<SqlResult> => {
    // Com o banco integrado: visualizadores executam apenas a SQL salva no gráfico.
    assertServerAccess("viewer");
    const guard = validateReadOnlySql(data.sql);
    if (!guard.ok) throw new Error(guard.error);
    const cfg = await loadConfig();
    const conn = await connect(cfg);
    const started = Date.now();
    try {
      await conn.query("SET SESSION TRANSACTION READ ONLY");
      await conn.query("START TRANSACTION READ ONLY");
      const [rows, fields] = await conn.query({
        sql: guard.sql,
        timeout: SQL_QUERY_TIMEOUT_MS,
        rowsAsArray: false,
      });
      await conn.query("ROLLBACK");
      const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
      const columns = Array.isArray(fields)
        ? fields.map((f: any) => String(f.name))
        : Object.keys(list[0] ?? {});
      const safe = list.slice(0, SQL_MAX_ROWS).map((r) => {
        const o: Record<string, SqlCell> = {};
        for (const c of columns) {
          const v = (r as any)[c];
          o[c] =
            v == null
              ? null
              : typeof v === "bigint"
                ? Number(v)
                : Buffer.isBuffer(v)
                  ? v.toString("utf8")
                  : typeof v === "number" || typeof v === "boolean" || typeof v === "string"
                    ? v
                    : v instanceof Date
                      ? v.toISOString()
                      : JSON.stringify(v);
        }
        return o;
      });
      return {
        columns,
        rows: safe,
        truncated: list.length > SQL_MAX_ROWS,
        totalRows: list.length,
        elapsedMs: Date.now() - started,
      };
    } catch (e: any) {
      await conn.query("ROLLBACK").catch(() => undefined);
      if (e?.code === "PROTOCOL_SEQUENCE_TIMEOUT")
        throw new Error("Tempo limite de 30 s excedido.", { cause: e });
      throw new Error(e?.sqlMessage ?? e?.message ?? "Falha ao executar a consulta.", { cause: e });
    } finally {
      await conn.end().catch(() => undefined);
    }
  });
