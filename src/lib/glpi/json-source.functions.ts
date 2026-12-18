import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertServerAccess } from "../server/guard.server";
import {
  JSON_MAX_BYTES,
  normalizeJsonPayload,
  validateJsonUrl,
  type JsonTable,
} from "./json-source";

export interface JsonSourceResult extends JsonTable {
  totalRows: number;
  truncated: boolean;
  elapsedMs: number;
}

/**
 * Busca uma fonte JSON externa (ex.: PowerDash) pelo servidor da aplicação,
 * evitando bloqueios de CORS no navegador. Somente GET, até 5 MB, 20 s.
 */
export const fetchJsonSource = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().max(4000) }))
  .handler(async ({ data }): Promise<JsonSourceResult> => {
    // Com o banco integrado: visualizadores buscam apenas URLs salvas em gráficos acessíveis.
    assertServerAccess("viewer");
    const v = validateJsonUrl(data.url);
    if (!v.ok) throw new Error(v.error);
    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(v.url, {
        headers: { Accept: "application/json" },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e: any) {
      const msg =
        e?.name === "TimeoutError"
          ? "Tempo esgotado ao buscar o JSON (20 s)."
          : `Não foi possível acessar ${v.url.host}.`;
      throw new Error(msg, { cause: e });
    }
    if (!res.ok) throw new Error(`A fonte respondeu ${res.status} ${res.statusText}.`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > JSON_MAX_BYTES) throw new Error("Resposta maior que 5 MB.");
    const text = await res.text();
    if (text.length > JSON_MAX_BYTES) throw new Error("Resposta maior que 5 MB.");
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch (e) {
      throw new Error("A resposta não é um JSON válido (verifique se o token ainda é válido).", {
        cause: e,
      });
    }
    const table = normalizeJsonPayload(payload);
    const total = Array.isArray((payload as any)?.data)
      ? (payload as any).data.length
      : Array.isArray(payload)
        ? payload.length
        : table.rows.length;
    return {
      ...table,
      totalRows: total,
      truncated: total > table.rows.length,
      elapsedMs: Date.now() - started,
    };
  });
