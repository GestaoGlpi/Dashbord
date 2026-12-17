import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertServerAccess } from "../server/guard.server";
import { DEFAULT_FIRST_RESPONSE_MIN } from "./csv";
import type { Ticket } from "./types";

/**
 * Integração REST GLPI (apirest.php). As requisições partem do servidor da
 * aplicação; as credenciais ficam no navegador do administrador e são enviadas
 * a cada chamada, sem serem gravadas no servidor.
 */

export const GLPI_PAGE_SIZE = 500;

const configSchema = z.object({
  url: z
    .string()
    .trim()
    .url("URL inválida.")
    .refine((u) => /^https?:\/\//i.test(u), "Use HTTP ou HTTPS."),
  appToken: z.string().trim().max(200).optional().default(""),
  userToken: z.string().trim().min(1, "Informe o token do usuário.").max(200),
});

export type GlpiApiConfig = z.input<typeof configSchema>;

// Campos da busca de Ticket no GLPI
const F = {
  name: 1,
  id: 2,
  requester: 4,
  technician: 5,
  category: 7,
  group: 8,
  status: 12,
  openedAt: 15,
  solvedAt: 17,
  modifiedAt: 19,
  entity: 80,
  takeIntoAccountDelay: 150,
} as const;

function baseUrl(url: string) {
  return url.replace(/\/+$/, "");
}

async function glpiFetch(url: string, headers: Record<string, string>) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...headers },
      signal: ctrl.signal,
    });
    const body = await res.text();
    let json: any = null;
    try {
      json = body ? JSON.parse(body) : null;
    } catch {
      /* resposta não JSON */
    }
    if (!res.ok && res.status !== 206) {
      const msg = Array.isArray(json) ? json.join(" — ") : body.slice(0, 200);
      throw new Error(`GLPI respondeu ${res.status}: ${msg || res.statusText}`);
    }
    return json;
  } catch (e: any) {
    if (e?.name === "AbortError")
      throw new Error("Tempo esgotado ao contatar o GLPI.", { cause: e });
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function withSession<T>(
  cfg: z.output<typeof configSchema>,
  fn: (h: Record<string, string>) => Promise<T>,
) {
  const base = baseUrl(cfg.url);
  const auth: Record<string, string> = { Authorization: `user_token ${cfg.userToken}` };
  if (cfg.appToken) auth["App-Token"] = cfg.appToken;
  const init = await glpiFetch(`${base}/initSession`, auth);
  const session = init?.session_token;
  if (!session) throw new Error("O GLPI não retornou um token de sessão.");
  const h: Record<string, string> = { "Session-Token": session };
  if (cfg.appToken) h["App-Token"] = cfg.appToken;
  try {
    return await fn(h);
  } finally {
    await glpiFetch(`${base}/killSession`, h).catch(() => undefined);
  }
}

const first = (v: unknown): string => {
  if (Array.isArray(v)) return first(v[0]);
  if (v == null) return "";
  return String(v)
    .split("$#$")[0]
    .replace(/<[^>]*>/g, "")
    .trim();
};

const lastSegment = (v: string) => v.split(" > ").pop()!.trim();

/** Datas do GLPI ("YYYY-MM-DD HH:MM:SS") interpretadas no horário de Brasília. */
function glpiDate(v: unknown): Date | null {
  const s = first(v);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2].length === 5 ? m[2] + ":00" : m[2]}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function mapGlpiRow(row: Record<string, unknown>): Ticket | null {
  const opened = glpiDate(row[F.openedAt]);
  const id = Number(first(row[F.id]));
  if (!opened || !Number.isFinite(id)) return null;
  const statusCode = Number(first(row[F.status]));
  const solvedAt = glpiDate(row[F.solvedAt]);
  const solved = (statusCode === 5 || statusCode === 6) && !!solvedAt;
  const delaySec = Number(first(row[F.takeIntoAccountDelay]));
  const entity = first(row[F.entity]);
  return {
    id,
    title: first(row[F.name]) || "Chamado",
    openedAt: opened.toISOString(),
    // valor de substituição quando o tempo retornado não é positivo
    firstResponseMin:
      delaySec > 0 ? Math.round((delaySec / 60) * 10) / 10 : DEFAULT_FIRST_RESPONSE_MIN,
    solutionHours: solved
      ? Math.max(0, Math.round(((solvedAt!.getTime() - opened.getTime()) / 3_600_000) * 100) / 100)
      : null,
    status: solved ? "Solucionado" : "Em aberto",
    team: lastSegment(first(row[F.group])) || "Sistemas",
    technician: first(row[F.technician]) || "Não atribuído",
    category: lastSegment(first(row[F.category])) || "Sem categoria",
    client: lastSegment(entity) || "Sem cliente",
    requester: first(row[F.requester]) || null,
    // O mapeamento atual da API não carrega o histórico de reabertura.
    reopened: null,
    updatedAt: glpiDate(row[F.modifiedAt])?.toISOString() ?? null,
  };
}

function toGlpiDateBrt(iso: string) {
  const d = new Date(new Date(iso).getTime() - 3 * 3_600_000);
  return d.toISOString().slice(0, 19).replace("T", " ");
}

export const testGlpiConnection = createServerFn({ method: "POST" })
  .validator(configSchema)
  .handler(async ({ data }) => {
    assertServerAccess("admin");
    return withSession(data, async (h) => {
      const base = baseUrl(data.url);
      const res = await glpiFetch(`${base}/search/Ticket?range=0-0&forcedisplay[0]=2`, h);
      return { ok: true as const, totalTickets: Number(res?.totalcount ?? 0) };
    });
  });

const pageSchema = z.object({
  config: configSchema,
  /** Meses de histórico (null = todo o histórico). */
  months: z.number().int().positive().max(240).nullable(),
  /** Atualização incremental: data ISO da última sincronização. */
  modifiedSince: z.string().datetime({ offset: true }).nullable(),
  offset: z.number().int().min(0),
});

export const fetchGlpiTicketsPage = createServerFn({ method: "POST" })
  .validator(pageSchema)
  .handler(async ({ data }) => {
    assertServerAccess("admin");
    const { config, months, modifiedSince, offset } = data;
    return withSession(config, async (h) => {
      const qs = new URLSearchParams();
      if (modifiedSince) {
        qs.set("criteria[0][field]", String(F.modifiedAt));
        qs.set("criteria[0][searchtype]", "morethan");
        qs.set("criteria[0][value]", toGlpiDateBrt(modifiedSince));
      } else if (months) {
        const from = new Date();
        from.setMonth(from.getMonth() - months);
        from.setDate(1);
        qs.set("criteria[0][field]", String(F.openedAt));
        qs.set("criteria[0][searchtype]", "morethan");
        qs.set("criteria[0][value]", toGlpiDateBrt(from.toISOString()).slice(0, 10) + " 00:00:00");
      }
      Object.values(F).forEach((f, i) => qs.set(`forcedisplay[${i}]`, String(f)));
      qs.set("range", `${offset}-${offset + GLPI_PAGE_SIZE - 1}`);
      qs.set("sort", String(F.id));
      qs.set("order", "ASC");
      const res = await glpiFetch(`${baseUrl(config.url)}/search/Ticket?${qs}`, h);
      const rows: Record<string, unknown>[] = Array.isArray(res?.data) ? res.data : [];
      const tickets = rows.map(mapGlpiRow).filter((t): t is Ticket => !!t);
      const total = Number(res?.totalcount ?? 0);
      const next = offset + GLPI_PAGE_SIZE;
      return { tickets, total, nextOffset: next < total && rows.length ? next : null };
    });
  });
