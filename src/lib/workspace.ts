import { kvDelete, kvGet, kvSet, kvUpdate } from "./backend/kv";
import { getCurrentUser } from "./access";

/**
 * Documentos compartilhados da aplicação.
 *
 * FASE ATUAL (sem banco): gravados localmente no navegador (IndexedDB).
 * Quando o banco for integrado, reimplementar `readDocument`, `writeDocument`,
 * `deleteDocument`, `recordActivity` e `listActivity` mantendo as assinaturas.
 */
export type DocumentKey =
  | "dataset"
  | "panels"
  | "panels_private"
  | "queries"
  | "comparison_charts"
  | "refresh_config"
  | "report_schedules"
  | "report_runs";

const ADMIN_ONLY_READ: DocumentKey[] = ["panels_private", "report_schedules", "report_runs"];
const docKey = (k: DocumentKey) => `doc:${k}`;

export class AccessDeniedError extends Error {
  constructor(msg = "Ação permitida apenas para administradores.") {
    super(msg);
  }
}

async function requireRole(admin: boolean) {
  const user = await getCurrentUser();
  if (!user || !user.role) throw new AccessDeniedError("Sessão sem acesso liberado.");
  if (admin && user.role !== "admin") throw new AccessDeniedError();
  return user;
}

export interface StoredDocument<T> {
  data: T;
  updatedAt: string;
  updatedBy: string | null;
}

export async function readDocument<T>(key: DocumentKey): Promise<StoredDocument<T> | null> {
  await requireRole(ADMIN_ONLY_READ.includes(key));
  return kvGet<StoredDocument<T>>(docKey(key));
}

export async function writeDocument<T>(key: DocumentKey, data: T): Promise<void> {
  const user = await requireRole(true);
  await kvSet<StoredDocument<T>>(docKey(key), {
    data,
    updatedAt: new Date().toISOString(),
    updatedBy: user.id,
  });
  await appendAudit(user.id, user.label, "document_updated", key);
}

export async function deleteDocument(key: DocumentKey): Promise<void> {
  const user = await requireRole(true);
  await kvDelete(docKey(key));
  await appendAudit(user.id, user.label, "document_deleted", key);
}

/** Atualização baseada no valor atual (usada para listas, ex.: execuções de relatórios). */
export async function updateDocument<T>(key: DocumentKey, fn: (cur: T | null) => T): Promise<T> {
  const user = await requireRole(true);
  const doc = await kvUpdate<StoredDocument<T>>(docKey(key), (cur) => ({
    data: fn(cur?.data ?? null),
    updatedAt: new Date().toISOString(),
    updatedBy: user.id,
  }));
  return doc.data;
}

// ---------------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------------

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
}

const AUDIT_KEY = "audit_logs";
const AUDIT_MAX = 5000;

export const ACTIVITY_LABELS: Record<string, string> = {
  login: "Entrada",
  logout: "Saída",
  signup: "Criação de conta",
  password_reset: "Redefinição de senha",
  export_excel: "Exportação Excel",
  export_csv: "Exportação CSV",
  export_pdf: "Exportação PDF",
  open_email: "Abertura do programa de e-mail",
  glpi_api_test: "Teste de conexão GLPI",
  glpi_api_sync: "Sincronização GLPI",
  csv_import: "Importação CSV",
  report_sent: "Envio de relatório",
  report_run: "Execução de agendamento",
  document_updated: "Alteração de configuração",
  document_deleted: "Remoção de configuração",
  access_changed: "Alteração de acesso",
  profile_updated: "Alteração de nome",
  user_deleted: "Exclusão de usuário",
  sql_config_updated: "Alteração da conexão SQL",
  sql_test: "Teste de conexão SQL",
};

/** Sem credenciais nem conteúdo integral de documentos. */
export async function appendAudit(
  actorId: string | null,
  actorLabel: string | null,
  action: string,
  target: string | null = null,
  details: Record<string, unknown> = {},
) {
  await kvUpdate<AuditEntry[]>(AUDIT_KEY, (cur) => {
    const list = cur ?? [];
    list.unshift({
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      actorId,
      actorLabel,
      action,
      target: target ? target.slice(0, 200) : null,
      details,
    });
    return list.slice(0, AUDIT_MAX);
  });
}

/** Registro de atividade do usuário atual (não falha a ação principal se o registro falhar). */
export async function recordActivity(
  action: string,
  target?: string | null,
  details: Record<string, unknown> = {},
) {
  try {
    const user = await getCurrentUser();
    await appendAudit(user?.id ?? null, user?.label ?? null, action, target ?? null, details);
  } catch (e) {
    console.warn("Falha ao registrar atividade", e);
  }
}

export async function listActivity(
  page: number,
  pageSize = 100,
): Promise<{ items: AuditEntry[]; total: number }> {
  await requireRole(true);
  const all = (await kvGet<AuditEntry[]>(AUDIT_KEY)) ?? [];
  return { items: all.slice((page - 1) * pageSize, page * pageSize), total: all.length };
}
