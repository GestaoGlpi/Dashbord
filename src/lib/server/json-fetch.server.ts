import {
  JSON_MAX_BYTES,
  normalizeJsonPayload,
  validateJsonUrl,
  type JsonTable,
} from "../glpi/json-source";

/** Busca uma URL JSON pelo servidor (GET, até 5 MB, 20 s) e normaliza em tabela. */
export async function fetchJsonTable(
  rawUrl: string,
  maxRows?: number,
): Promise<JsonTable & { totalRows: number }> {
  const v = validateJsonUrl(rawUrl);
  if (!v.ok) throw new Error(v.error);
  let res: Response;
  try {
    res = await fetch(v.url, {
      headers: { Accept: "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e: any) {
    throw new Error(
      e?.name === "TimeoutError"
        ? "Tempo esgotado ao buscar o JSON (20 s)."
        : `Não foi possível acessar ${v.url.host}.`,
      { cause: e },
    );
  }
  if (!res.ok) throw new Error(`A fonte respondeu ${res.status} ${res.statusText}.`);
  if (Number(res.headers.get("content-length") ?? 0) > JSON_MAX_BYTES)
    throw new Error("Resposta maior que 5 MB.");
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
  const table = normalizeJsonPayload(payload, maxRows);
  const raw = (payload as any)?.data ?? (Array.isArray(payload) ? payload : null);
  return { ...table, totalRows: Array.isArray(raw) ? raw.length : table.rows.length };
}
