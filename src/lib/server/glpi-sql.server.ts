import type { Connection } from "mysql2/promise";
import {
  SQL_CONNECT_TIMEOUT_MS,
  SQL_MAX_ROWS,
  SQL_QUERY_TIMEOUT_MS,
  validateReadOnlySql,
} from "../glpi/sql-guard";
import { readSetting } from "./db.server";

/** Conexão somente leitura ao banco MySQL/MariaDB do GLPI (configuração privada no servidor). */
export interface GlpiDbConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  updatedAt: string;
}

export const GLPI_DB_SETTING = "glpi_db";

export type SqlCell = string | number | boolean | null;

export interface SqlResult {
  columns: string[];
  rows: Record<string, SqlCell>[];
  truncated: boolean;
  totalRows: number;
  elapsedMs: number;
}

export function loadGlpiDbConfig(): GlpiDbConfig {
  const cfg = readSetting<GlpiDbConfig>(GLPI_DB_SETTING);
  if (!cfg) throw new Error("Conexão SQL não configurada.");
  return cfg;
}

export async function connectGlpi(cfg: Omit<GlpiDbConfig, "updatedAt">): Promise<Connection> {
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
    timezone: "local",
  });
}

function toCell(v: unknown): SqlCell {
  if (v == null) return null;
  if (typeof v === "bigint") return Number(v);
  if (Buffer.isBuffer(v)) return v.toString("utf8");
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") return v;
  if (v instanceof Date) return v.toISOString();
  return JSON.stringify(v);
}

/**
 * Consulta de leitura: uma única instrução SELECT/WITH, transação READ ONLY,
 * timeout de 30 s. `maxRows` limita o retorno (não é um LIMIT na SQL).
 */
export async function runReadOnly(
  sql: string,
  values: (string | number | null)[] = [],
  opts: { maxRows?: number; conn?: Connection; skipGuard?: boolean } = {},
): Promise<SqlResult> {
  const maxRows = opts.maxRows ?? SQL_MAX_ROWS;
  let text = sql;
  if (!opts.skipGuard) {
    const guard = validateReadOnlySql(sql);
    if (!guard.ok) throw new Error(guard.error);
    text = guard.sql;
  }
  const conn = opts.conn ?? (await connectGlpi(loadGlpiDbConfig()));
  const started = Date.now();
  try {
    await conn.query("START TRANSACTION READ ONLY");
    const [rows, fields] = await conn.query({ sql: text, values, timeout: SQL_QUERY_TIMEOUT_MS });
    await conn.query("ROLLBACK");
    const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
    const columns = Array.isArray(fields)
      ? fields.map((f: any) => String(f.name))
      : Object.keys(list[0] ?? {});
    return {
      columns,
      rows: list
        .slice(0, maxRows)
        .map((r) => Object.fromEntries(columns.map((c) => [c, toCell(r[c])]))),
      truncated: list.length > maxRows,
      totalRows: list.length,
      elapsedMs: Date.now() - started,
    };
  } catch (e: any) {
    await conn.query("ROLLBACK").catch(() => undefined);
    if (e?.code === "PROTOCOL_SEQUENCE_TIMEOUT")
      throw new Error("Tempo limite de 30 s excedido.", { cause: e });
    throw new Error(e?.sqlMessage ?? e?.message ?? "Falha ao executar a consulta.", { cause: e });
  } finally {
    if (!opts.conn) await conn.end().catch(() => undefined);
  }
}
