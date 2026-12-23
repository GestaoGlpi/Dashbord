import {
  deleteDocumentFn,
  exportBackupFn,
  getDocumentFn,
  importBackupFn,
  listActivityFn,
  recordActivityFn,
  saveDocumentFn,
  type DocumentKey,
} from "./workspace.functions";

export type { DocumentKey } from "./workspace.functions";

/**
 * Documentos compartilhados, guardados no banco da aplicação (servidor).
 * Leitura conforme o papel; gravação somente por administradores (verificado no servidor).
 */

export interface StoredDocument<T> {
  data: T;
  updatedAt: string;
  updatedBy: string | null;
}

export async function readDocument<T>(key: DocumentKey): Promise<StoredDocument<T> | null> {
  const r = await getDocumentFn({ data: { key } });
  return r
    ? { data: JSON.parse(r.json) as T, updatedAt: r.updatedAt, updatedBy: r.updatedBy }
    : null;
}

export async function writeDocument<T>(key: DocumentKey, data: T): Promise<void> {
  await saveDocumentFn({ data: { key, data } });
}

export async function deleteDocument(key: DocumentKey): Promise<void> {
  await deleteDocumentFn({ data: { key } });
}

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
}

export const ACTIVITY_LABELS: Record<string, string> = {
  login: "Entrada",
  logout: "Saída",
  signup: "Criação de conta",
  email_verified: "Confirmação de e-mail",
  email_verified_by_admin: "E-mail confirmado pelo administrador",
  password_reset: "Redefinição de senha",
  reset_link_created: "Link de redefinição gerado",
  export_excel: "Exportação Excel",
  export_csv: "Exportação CSV",
  export_pdf: "Exportação PDF",
  open_email: "Abertura do programa de e-mail",
  glpi_api_test: "Teste de conexão GLPI",
  glpi_api_config: "Configuração da API do GLPI",
  glpi_api_removed: "Remoção da API do GLPI",
  json_tickets_sync: "Carga de chamados pelo PowerDash",
  glpi_api_sync: "Sincronização GLPI (API)",
  glpi_sql_sync: "Sincronização GLPI (banco)",
  csv_import: "Importação CSV",
  report_sent: "Envio de relatório",
  document_updated: "Alteração de configuração",
  document_deleted: "Remoção de configuração",
  access_changed: "Alteração de acesso",
  profile_updated: "Alteração de nome",
  user_deleted: "Exclusão de usuário",
  sql_config_updated: "Alteração da conexão SQL",
  sql_test: "Teste de conexão SQL",
  backup_exported: "Backup exportado",
  backup_imported: "Backup importado",
  alert_test: "Teste de alerta",
};

type ActivityAction = Parameters<typeof recordActivityFn>[0]["data"]["action"];

/** Registro de atividade do usuário atual (não interrompe a ação principal se falhar). */
export async function recordActivity(
  action: ActivityAction,
  target?: string | null,
  details: Record<string, string | number | boolean | null> = {},
) {
  try {
    await recordActivityFn({ data: { action, target: target ?? null, details } });
  } catch (e) {
    console.warn("Falha ao registrar atividade", e);
  }
}

export async function listActivity(
  page: number,
  pageSize = 100,
): Promise<{ items: AuditEntry[]; total: number }> {
  return listActivityFn({ data: { page, pageSize } });
}

export const exportBackup = (includeDataset: boolean) =>
  exportBackupFn({ data: { includeDataset } });

export const importBackup = (
  documents: Record<string, unknown>,
  mode: "replace" | "merge-panels",
) => importBackupFn({ data: { documents, mode } });
