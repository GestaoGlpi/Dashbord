/**
 * Validação de SQL somente leitura.
 * Complementa (não substitui) a transação READ ONLY e um usuário de banco com permissão apenas de leitura.
 */

export const SQL_MAX_ROWS = 1000;
export const SQL_CONNECT_TIMEOUT_MS = 10_000;
export const SQL_QUERY_TIMEOUT_MS = 30_000;

const FORBIDDEN = [
  "insert",
  "update",
  "delete",
  "merge",
  "upsert",
  "create",
  "alter",
  "drop",
  "truncate",
  "rename",
  "grant",
  "revoke",
  "set",
  "lock",
  "unlock",
  "call",
  "exec",
  "execute",
  "prepare",
  "deallocate",
  "do",
  "handler",
  "load",
  "outfile",
  "dumpfile",
  "load_file",
  "infile",
  "flush",
  "reset",
  "purge",
  "kill",
  "shutdown",
  "install",
  "uninstall",
  "begin",
  "commit",
  "rollback",
  "savepoint",
  "start",
  "xa",
  "sleep",
  "benchmark",
  "get_lock",
  "release_lock",
  "into",
];

export type SqlGuardResult = { ok: true; sql: string } | { ok: false; error: string };

/**
 * Remove comentários e conteúdo de strings para análise de palavras-chave. Tudo em uma única
 * passada: um comentário dentro de aspas (ou o contrário) não esconde parte da consulta.
 * No MySQL, "--" só inicia comentário quando seguido de espaço.
 */
function stripForAnalysis(sql: string): string {
  return sql.replace(
    /'(?:[^'\\]|\\[\s\S]|'')*'|"(?:[^"\\]|\\[\s\S]|"")*"|`[^`]*`|\/\*[\s\S]*?\*\/|--(?=\s|$)[^\n]*|#[^\n]*/g,
    (m) => (/^['"`]/.test(m) ? m[0] + m[0] : " "),
  );
}

export function validateReadOnlySql(input: string): SqlGuardResult {
  const sql = (input ?? "").trim().replace(/;+\s*$/, "");
  if (!sql) return { ok: false, error: "Informe uma consulta SQL." };
  if (sql.length > 20_000) return { ok: false, error: "Consulta muito longa." };
  if (/\/\*!/.test(sql))
    return { ok: false, error: "Comentários executáveis do MySQL não são permitidos." };
  const analysed = stripForAnalysis(sql);
  if (analysed.includes(";")) return { ok: false, error: "Apenas uma consulta por execução." };
  if (!/^\s*(select|with)\b/i.test(analysed))
    return { ok: false, error: "A consulta deve começar com SELECT ou WITH." };
  const words = analysed.toLowerCase().match(/[a-z_]+/g) ?? [];
  const found = words.find((w) => FORBIDDEN.includes(w));
  if (found)
    return {
      ok: false,
      error: `Comando não permitido em consulta de leitura: ${found.toUpperCase()}.`,
    };
  if (/\bfor\s+update\b|\block\s+in\s+share\s+mode\b/i.test(analysed)) {
    return { ok: false, error: "Bloqueios de linha não são permitidos." };
  }
  if (/@@|@\w+\s*:=/.test(analysed))
    return { ok: false, error: "Variáveis de sessão não são permitidas." };
  return { ok: true, sql };
}
