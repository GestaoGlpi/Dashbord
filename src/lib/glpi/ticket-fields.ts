/** Rótulos de campos do GLPI guardados como número. */

export const PRIORITIES = [
  "Muito baixa",
  "Baixa",
  "Média",
  "Alta",
  "Muito alta",
  "Crítica",
] as const;

/** 1–6 do GLPI ou o próprio texto → rótulo; null quando não informado. */
export function priorityLabel(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || s === "0") return null;
  const n = Number(s);
  if (Number.isInteger(n)) return PRIORITIES[n - 1] ?? null;
  return PRIORITIES.find((p) => p.toLowerCase() === s.toLowerCase()) ?? s;
}

/** Posição da prioridade (1 a 6), para ordenar. */
export function priorityRank(label: string | null | undefined): number | null {
  const i = PRIORITIES.findIndex((p) => p === label);
  return i < 0 ? null : i + 1;
}

/** 1 = Incidente, 2 = Requisição. */
export function typeLabel(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s || s === "0") return null;
  if (s === "1") return "Incidente";
  if (s === "2") return "Requisição";
  return s;
}
