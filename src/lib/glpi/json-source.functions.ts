import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { readDoc } from "../server/db.server";
import { fetchJsonTable } from "../server/json-fetch.server";
import { findAccessibleWidget } from "../server/widgets.server";
import { combineTables, sourcesForTeam, type JsonSourceEntry, type JsonTable } from "./json-source";
import { bindUrlParams } from "./sql-params";

export interface JsonSourceResult extends JsonTable {
  /** O filtro de equipe foi aplicado pela equipe cadastrada nas fontes. */
  teamBySource?: boolean;
  totalRows: number;
  truncated: boolean;
  elapsedMs: number;
  /** Origem (protocolo + host) da primeira fonte — base para links de chamados. */
  origin: string | null;
}

const paramsInput = z
  .object({
    inicio: z.string().max(30).nullable(),
    fim: z.string().max(30).nullable(),
    equipe: z.string().max(200).nullable(),
    cliente: z.string().max(200).nullable(),
  })
  .partial()
  .optional();

type Params = z.infer<typeof paramsInput>;

function librarySources(): JsonSourceEntry[] {
  return readDoc<{ items: JsonSourceEntry[] }>("json_sources")?.data?.items ?? [];
}

async function load(
  spec: { sourceIds?: string[]; url?: string; valueIndex?: number },
  params: Params,
): Promise<JsonSourceResult> {
  const started = Date.now();
  const lib = librarySources();
  const selected: { name: string; url: string; team?: string | null }[] = (spec.sourceIds ?? [])
    .map((id) => lib.find((s) => s.id === id))
    .filter((s): s is JsonSourceEntry => !!s)
    .map((s) => ({ name: s.name, url: s.url, team: s.team ?? null }));
  if (!selected.length && spec.url) selected.push({ name: "", url: spec.url });
  if (!selected.length)
    throw new Error("Nenhuma fonte JSON selecionada (ou a fonte foi removida da biblioteca).");
  // filtro de equipe pela equipe cadastrada em cada fonte
  const byTeam = sourcesForTeam(selected, params?.equipe);
  const entries = byTeam.entries;
  if (!entries.length) {
    return {
      name: null,
      comment: null,
      columns: [],
      rows: [],
      totalRows: 0,
      truncated: false,
      elapsedMs: Date.now() - started,
      origin: null,
      teamBySource: true,
    };
  }
  const tables = await Promise.all(
    entries.map(async (e) => ({
      name: e.name,
      table: await fetchJsonTable(bindUrlParams(e.url, params ?? {})),
    })),
  );
  let origin: string | null = null;
  try {
    origin = new URL(entries[0].url).origin;
  } catch {
    /* ignorado */
  }
  if (tables.length === 1) {
    const t = tables[0].table;
    return {
      ...t,
      teamBySource: byTeam.applied,
      name: t.name ?? (tables[0].name || null),
      truncated: t.totalRows > t.rows.length,
      elapsedMs: Date.now() - started,
      origin,
    };
  }
  const combined = combineTables(
    tables.map((t) => ({ name: t.name || t.table.name || "Fonte", table: t.table })),
    spec.valueIndex ?? 0,
  );
  return {
    ...combined,
    teamBySource: byTeam.applied,
    totalRows: combined.rows.length,
    truncated: false,
    elapsedMs: Date.now() - started,
    origin,
  };
}

/** Prévia no editor — somente administradores (podem informar URL livre). */
export const previewJsonFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      url: z.string().max(4000).optional(),
      sourceIds: z.array(z.string().max(100)).max(20).optional(),
      valueIndex: z.number().int().min(0).max(50).optional(),
      params: paramsInput,
    }),
  )
  .handler(async ({ data }) => {
    requireUser("admin");
    return load(data, data.params);
  });

/** Dados de um gráfico JSON salvo (qualquer usuário com acesso ao painel; o token fica no servidor). */
export const runJsonWidgetFn = createServerFn({ method: "POST" })
  .validator(
    z.object({ panelId: z.string().max(100), widgetId: z.string().max(100), params: paramsInput }),
  )
  .handler(async ({ data }) => {
    const me = requireUser("viewer");
    const w = findAccessibleWidget(me, data.panelId, data.widgetId);
    if (w.kind !== "json") throw new Error("Este gráfico não é uma fonte JSON.");
    return load({ sourceIds: w.sourceIds, url: w.url, valueIndex: w.valueIndex }, data.params);
  });
