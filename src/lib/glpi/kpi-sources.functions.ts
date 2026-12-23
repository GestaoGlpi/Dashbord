import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "../server/auth.server";
import { readDoc } from "../server/db.server";
import { fetchJsonTable } from "../server/json-fetch.server";
import {
  computeKpiFromTable,
  sourcesForTeam,
  type JsonSourceEntry,
  type KpiSourceItem,
  type KpiSourceValue,
  type SummaryKpiKey,
} from "./json-source";
import { bindUrlParams } from "./sql-params";
import { paramsInput } from "./params-schema";

/**
 * Valores dos quadrados do resumo que usam fontes JSON. A URL (com token) fica no
 * servidor; qualquer usuário com acesso recebe só os números.
 */
export const getKpiSourceValuesFn = createServerFn({ method: "POST" })
  .validator(z.object({ params: paramsInput }))
  .handler(async ({ data }): Promise<Partial<Record<SummaryKpiKey, KpiSourceValue>>> => {
    requireUser("viewer");
    const items = readDoc<{ items: KpiSourceItem[] }>("kpi_sources")?.data?.items ?? [];
    if (!items.length) return {};
    const lib = readDoc<{ items: JsonSourceEntry[] }>("json_sources")?.data?.items ?? [];
    const cache = new Map<string, ReturnType<typeof fetchJsonTable>>();
    const out: Partial<Record<SummaryKpiKey, KpiSourceValue>> = {};
    for (const item of items) {
      const src = lib.find((s) => s.id === item.sourceId);
      if (!src) {
        out[item.key] = {
          value: null,
          previous: null,
          sourceName: "?",
          error: "Fonte removida da biblioteca.",
        };
        continue;
      }
      if (!sourcesForTeam([src], data.params?.equipe).entries.length) {
        out[item.key] = { value: null, previous: null, sourceName: src.name, hiddenByTeam: true };
        continue;
      }
      try {
        const url = bindUrlParams(src.url, data.params ?? {});
        // quadrados leem a lista inteira (ex.: um chamado por linha)
        if (!cache.has(url)) cache.set(url, fetchJsonTable(url, 200_000));
        const t = await cache.get(url)!;
        const r = computeKpiFromTable(t, item, {
          start: data.params?.inicio,
          end: data.params?.fim,
          team: src.team ? null : data.params?.equipe,
          technician: data.params?.tecnico,
          category: data.params?.categoria,
          client: data.params?.cliente,
          priority: data.params?.prioridade,
          type: data.params?.tipo,
          location: data.params?.localizacao,
        });
        out[item.key] = { ...r, sourceName: src.name };
      } catch (e: any) {
        out[item.key] = {
          value: null,
          previous: null,
          sourceName: src.name,
          error: e?.message ?? String(e),
        };
      }
    }
    return out;
  });
