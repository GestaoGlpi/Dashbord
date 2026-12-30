import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { serverConfig } from "./config.server";

/**
 * Banco da aplicação (SQLite em DATA_DIR/app.db): contas, sessões, documentos
 * compartilhados, auditoria, execuções de relatórios, alertas e configurações privadas.
 * Todo o acesso passa por este módulo e pelos *.functions.ts — trocar de banco
 * significa reimplementar as funções daqui.
 */

let db: DatabaseSync | null = null;

const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE COLLATE NOCASE,
     name TEXT NOT NULL,
     password_hash TEXT NOT NULL,
     role TEXT CHECK (role IN ('admin', 'viewer')),
     email_verified INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL
   );
   CREATE TABLE sessions (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL,
     user_agent TEXT
   );
   CREATE TABLE tokens (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL CHECK (kind IN ('verify', 'reset')),
     expires_at TEXT NOT NULL
   );
   CREATE TABLE documents (
     key TEXT PRIMARY KEY,
     data TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     updated_by TEXT
   );
   CREATE TABLE audit_logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at TEXT NOT NULL,
     actor_id TEXT,
     actor_label TEXT,
     action TEXT NOT NULL,
     target TEXT,
     details TEXT NOT NULL DEFAULT '{}'
   );
   CREATE INDEX audit_logs_created ON audit_logs(created_at DESC);
   CREATE TABLE report_runs (
     id TEXT PRIMARY KEY,
     schedule_id TEXT NOT NULL,
     schedule_name TEXT,
     occurrence TEXT NOT NULL,
     created_at TEXT NOT NULL,
     recipients TEXT NOT NULL DEFAULT '[]',
     status TEXT NOT NULL,
     message TEXT,
     UNIQUE (schedule_id, occurrence)
   );
   CREATE TABLE settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE TABLE alert_state (
     rule_id TEXT NOT NULL,
     item_key TEXT NOT NULL,
     notified_at TEXT NOT NULL,
     PRIMARY KEY (rule_id, item_key)
   );
   CREATE TABLE alert_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     created_at TEXT NOT NULL,
     rule_id TEXT NOT NULL,
     rule_name TEXT,
     status TEXT NOT NULL,
     message TEXT
   );`,
  // cobranças de chamados (registro para evitar cobranças duplicadas)
  `CREATE TABLE ticket_charges (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     ticket_id INTEGER NOT NULL,
     created_at TEXT NOT NULL,
     actor_id TEXT,
     actor_label TEXT,
     channel TEXT NOT NULL,
     technician TEXT,
     team TEXT
   );
   CREATE INDEX ticket_charges_ticket ON ticket_charges(ticket_id, created_at DESC);
   CREATE INDEX ticket_charges_created ON ticket_charges(created_at DESC);`,
];

export function getDb(): DatabaseSync {
  if (db) return db;
  mkdirSync(serverConfig.dataDir, { recursive: true, mode: 0o700 });
  db = new DatabaseSync(path.join(serverConfig.dataDir, "app.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.prepare("SELECT version FROM schema_version").get() as
    { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) db.prepare("INSERT INTO schema_version (version) VALUES (0)").run();
  while (version < MIGRATIONS.length) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version]);
      version++;
      db.prepare("UPDATE schema_version SET version = ?").run(version);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return db;
}

/** Usado apenas em testes. */
export function __setTestDb(instance: DatabaseSync | null) {
  db = instance;
}

export const nowIso = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Documentos e configurações
// ---------------------------------------------------------------------------

/** Documento como está gravado (texto JSON), sem converter. */
export function readDocText(
  key: string,
): { json: string; updatedAt: string; updatedBy: string | null } | null {
  const r = getDb()
    .prepare("SELECT data, updated_at, updated_by FROM documents WHERE key = ?")
    .get(key) as { data: string; updated_at: string; updated_by: string | null } | undefined;
  return r ? { json: r.data, updatedAt: r.updated_at, updatedBy: r.updated_by } : null;
}

export function readDoc<T>(
  key: string,
): { data: T; updatedAt: string; updatedBy: string | null } | null {
  const r = readDocText(key);
  return r
    ? { data: JSON.parse(r.json) as T, updatedAt: r.updatedAt, updatedBy: r.updatedBy }
    : null;
}

/** Origem dos chamados em uso, sem carregar a lista inteira na memória. */
export function readDatasetSource(): string | null {
  const r = getDb()
    .prepare("SELECT json_extract(data, '$.source') AS source FROM documents WHERE key = 'dataset'")
    .get() as { source: string | null } | undefined;
  return r?.source ?? null;
}

export function writeDoc(key: string, data: unknown, userId: string | null) {
  getDb()
    .prepare(
      `INSERT INTO documents (key, data, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .run(key, JSON.stringify(data), nowIso(), userId);
}

export function deleteDoc(key: string) {
  getDb().prepare("DELETE FROM documents WHERE key = ?").run(key);
}

export function readSetting<T>(key: string): T | null {
  const r = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : null;
}

export function writeSetting(key: string, value: unknown) {
  getDb()
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(value), nowIso());
}

/** Auditoria: sem credenciais nem conteúdo integral de documentos. */
export function audit(
  actorId: string | null,
  actorLabel: string | null,
  action: string,
  target: string | null = null,
  details: Record<string, unknown> = {},
) {
  getDb()
    .prepare(
      "INSERT INTO audit_logs (created_at, actor_id, actor_label, action, target, details) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      nowIso(),
      actorId,
      actorLabel,
      action.slice(0, 80),
      target ? target.slice(0, 200) : null,
      JSON.stringify(details),
    );
}

const AUTO_AUDIT_MS = 5 * 60_000;

/** Registra uma carga de chamados. As automáticas entram no máximo a cada 5 minutos. */
export function auditSync(
  actorId: string | null,
  actorLabel: string | null,
  action: string,
  target: string | null,
  details: Record<string, unknown>,
) {
  if (!actorId) {
    const since = new Date(Date.now() - AUTO_AUDIT_MS).toISOString();
    const recent = getDb()
      .prepare(
        "SELECT 1 FROM audit_logs WHERE created_at > ? AND action = ? AND actor_id IS NULL LIMIT 1",
      )
      .get(since, action);
    if (recent) return;
  }
  audit(actorId, actorLabel, action, target, details);
}

export function deleteSetting(key: string) {
  getDb().prepare("DELETE FROM settings WHERE key = ?").run(key);
}
