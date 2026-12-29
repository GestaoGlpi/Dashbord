import {
  JSON_MAX_BYTES,
  normalizeJsonPayload,
  validateJsonUrl,
  type JsonTable,
} from "../glpi/json-source";

/** Lê a resposta aos poucos e desiste assim que passa do limite (null = grande demais). */
async function readLimited(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** Busca uma URL JSON pelo servidor (GET, até 5 MB e 20 s, salvo limites próprios) e normaliza em tabela. */
export async function fetchJsonTable(
  rawUrl: string,
  maxRows?: number,
  limits: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<JsonTable & { totalRows: number }> {
  const maxBytes = limits.maxBytes ?? JSON_MAX_BYTES;
  const timeoutMs = limits.timeoutMs ?? 20_000;
  const tooBig = () => new Error(`Resposta maior que ${maxBytes / 1024 / 1024} MB.`);
  const v = validateJsonUrl(rawUrl);
  if (!v.ok) throw new Error(v.error);
  let res: Response;
  try {
    res = await fetch(v.url, {
      headers: { Accept: "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e: any) {
    throw new Error(
      e?.name === "TimeoutError"
        ? `Tempo esgotado ao buscar o JSON (${timeoutMs / 1000} s).`
        : `Não foi possível acessar ${v.url.host}.`,
      { cause: e },
    );
  }
  if (!res.ok) throw new Error(`A fonte respondeu ${res.status} ${res.statusText}.`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw tooBig();
  const text = await readLimited(res, maxBytes);
  if (text == null) throw tooBig();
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
