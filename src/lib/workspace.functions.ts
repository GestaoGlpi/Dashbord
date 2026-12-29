import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "./server/auth.server";
import { audit, deleteDoc, getDb, readDoc, writeDoc } from "./server/db.server";
import { panelsForViewer } from "./server/widgets.server";

export const DOCUMENT_KEYS = [
  "dataset",
  "panels",
  "panels_private",
  "queries",
  "comparison_charts",
  "refresh_config",
  "report_schedules",
  "json_sources",
  "alert_rules",
  "kpi_sources",
  "charge_config",
  "local_queries",
  "priority_clients",
] as const;
export type DocumentKey = (typeof DOCUMENT_KEYS)[number];

/** Documentos que só administradores leem (contêm configuração restrita ou tokens). */
export const ADMIN_ONLY_DOCS: DocumentKey[] = [
  "panels_private",
  "report_schedules",
  "json_sources",
  "alert_rules",
  "local_queries",
];

/** Documentos incluídos no backup (o conjunto de chamados é recarregável pela origem). */
export const BACKUP_DOCS: DocumentKey[] = DOCUMENT_KEYS.filter((k) => k !== "dataset");

const keySchema = z.enum(DOCUMENT_KEYS);

export const getDocumentFn = createServerFn({ method: "GET" })
  .validator(z.object({ key: keySchema }))
  .handler(async ({ data }) => {
    const me = requireUser(ADMIN_ONLY_DOCS.includes(data.key) ? "admin" : "viewer");
    const doc = readDoc<unknown>(data.key);
    if (doc && data.key === "panels" && me.role !== "admin") doc.data = panelsForViewer(doc.data);
    // conteúdo livre vai como texto JSON (o navegador converte)
    return doc
      ? { json: JSON.stringify(doc.data), updatedAt: doc.updatedAt, updatedBy: doc.updatedBy }
      : null;
  });

export const saveDocumentFn = createServerFn({ method: "POST" })
  .validator(z.object({ key: keySchema, data: z.unknown() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const size = JSON.stringify(data.data ?? null).length;
    if (size > 60 * 1024 * 1024) throw new Error("Documento grande demais.");
    writeDoc(data.key, data.data, me.id);
    audit(me.id, me.label, "document_updated", data.key);
    return { ok: true as const };
  });

export const deleteDocumentFn = createServerFn({ method: "POST" })
  .validator(z.object({ key: keySchema }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    deleteDoc(data.key);
    audit(me.id, me.label, "document_deleted", data.key);
    return { ok: true as const };
  });

const ACTIVITY_ACTIONS = [
  "export_excel",
  "export_csv",
  "export_pdf",
  "open_email",
  "glpi_api_test",
  "glpi_api_sync",
  "csv_import",
  "report_sent",
  "sql_config_updated",
  "sql_test",
] as const;

/** O que quem só visualiza pode registrar; o restante são ações de administrador. */
const VIEWER_ACTIONS: readonly string[] = [
  "export_excel",
  "export_csv",
  "export_pdf",
  "open_email",
];

export const recordActivityFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      action: z.enum(ACTIVITY_ACTIONS),
      target: z.string().max(200).nullable(),
      details: z
        .record(z.string(), z.union([z.string().max(200), z.number(), z.boolean(), z.null()]))
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser(VIEWER_ACTIONS.includes(data.action) ? "viewer" : "admin");
    audit(me.id, me.label, data.action, data.target, data.details ?? {});
    return { ok: true as const };
  });

export const listActivityFn = createServerFn({ method: "GET" })
  .validator(
    z.object({ page: z.number().int().min(1), pageSize: z.number().int().min(1).max(500) }),
  )
  .handler(async ({ data }) => {
    requireUser("admin");
    const db = getDb();
    const total = (db.prepare("SELECT COUNT(*) AS n FROM audit_logs").get() as { n: number }).n;
    const rows = db
      .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(data.pageSize, (data.page - 1) * data.pageSize) as {
      id: number;
      created_at: string;
      actor_id: string | null;
      actor_label: string | null;
      action: string;
      target: string | null;
      details: string;
    }[];
    return {
      total,
      items: rows.map((r) => ({
        id: String(r.id),
        createdAt: r.created_at,
        actorId: r.actor_id,
        actorLabel: r.actor_label,
        action: r.action,
        target: r.target,
        details: JSON.parse(r.details || "{}") as Record<string, string | number | boolean | null>,
      })),
    };
  });

// ---------------------------------------------------------------------------
// Backup (exportar / importar configurações)
// ---------------------------------------------------------------------------

export interface BackupFile {
  app: "pontestur-glpi-painel";
  version: 1;
  exportedAt: string;
  documents: Partial<Record<DocumentKey, unknown>>;
}

export const exportBackupFn = createServerFn({ method: "GET" })
  .validator(z.object({ includeDataset: z.boolean() }))
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const documents: Record<string, unknown> = {};
    for (const k of data.includeDataset ? DOCUMENT_KEYS : BACKUP_DOCS) {
      const d = readDoc<unknown>(k);
      if (d) documents[k] = d.data;
    }
    audit(me.id, me.label, "backup_exported", null, { documents: Object.keys(documents).length });
    return JSON.stringify({
      app: "pontestur-glpi-painel",
      version: 1,
      exportedAt: new Date().toISOString(),
      documents,
    } satisfies BackupFile);
  });

export const importBackupFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      documents: z.record(z.string(), z.unknown()),
      mode: z.enum(["replace", "merge-panels"]),
    }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("admin");
    const imported: string[] = [];
    for (const [key, value] of Object.entries(data.documents)) {
      if (!(DOCUMENT_KEYS as readonly string[]).includes(key) || value == null) continue;
      const k = key as DocumentKey;
      if (data.mode === "merge-panels" && (k === "panels" || k === "panels_private")) {
        const cur = (readDoc<{ panels: { id: string }[] }>(k)?.data?.panels ?? []) as {
          id: string;
        }[];
        const inc = ((value as { panels?: { id: string }[] }).panels ?? []) as { id: string }[];
        const ids = new Set(cur.map((p) => p.id));
        writeDoc(k, { panels: [...cur, ...inc.filter((p) => !ids.has(p.id))] }, me.id);
      } else {
        writeDoc(k, value, me.id);
      }
      imported.push(k);
    }
    audit(me.id, me.label, "backup_imported", null, { documents: imported.join(",") });
    return { imported };
  });
