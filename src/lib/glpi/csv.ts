import { priorityLabel, typeLabel } from "./ticket-fields";
import { hoursBetween } from "./metrics";
import type { Dataset, Ticket } from "./types";

/** Valor de substituição quando a primeira resposta não é informada/convertível. */
export const DEFAULT_FIRST_RESPONSE_MIN = 30;

/** Detecta separador (vírgula ou ponto e vírgula) pela primeira linha. */
export function detectSeparator(text: string): "," | ";" {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const semi = (firstLine.match(/;/g) ?? []).length;
  const comma = (firstLine.match(/,/g) ?? []).length;
  return semi > comma ? ";" : ",";
}

/** Parser CSV com aspas, aspas escapadas ("") e quebras de linha dentro de células. */
export function parseCsv(text: string, sep = detectSeparator(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const normalize = (h: string) =>
  h
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Aliases de colunas em português e inglês. */
export const COLUMN_ALIASES: Record<
  | keyof Omit<
      Ticket,
      | "status"
      | "solutionHours"
      | "reopened"
      | "updatedAt"
      | "dueAt"
      | "glpiStatus"
      | "awaitingFirstResponse"
      | "extra"
      | "pendingHours"
      | "pendingLateHours"
      | "firstReplyAt"
      | "replies"
      | "hops"
      | "linked"
    >
  | "solvedAt"
  | "status",
  string[]
> = {
  id: ["id", "numero", "n", "chamado", "ticket", "ticket id", "numero do chamado"],
  title: ["titulo", "title", "assunto", "nome", "name", "descricao", "subject"],
  openedAt: [
    "data de abertura",
    "abertura",
    "aberto em",
    "data",
    "opened",
    "opening date",
    "date",
    "created",
    "created at",
    "data abertura",
  ],
  solvedAt: [
    "data de solucao",
    "solucao",
    "solucionado em",
    "data solucao",
    "resolved",
    "solve date",
    "solved at",
    "resolution date",
    "data de fechamento",
    "fechamento",
    "closed at",
  ],
  firstResponseMin: [
    "primeira resposta",
    "tempo primeira resposta",
    "first response",
    "first response min",
    "tempo de resposta",
    "resposta min",
    "primeira resposta min",
  ],
  team: [
    "equipe",
    "grupo",
    "grupo tecnico",
    "team",
    "group",
    "assigned group",
    "grupo responsavel",
  ],
  technician: [
    "tecnico",
    "technician",
    "responsavel",
    "atribuido a",
    "assigned to",
    "tecnico responsavel",
  ],
  category: ["categoria", "category", "classificacao"],
  client: ["cliente", "entidade", "client", "entity", "customer"],
  requester: ["requerente", "solicitante", "departamento", "requester", "department"],
  priority: ["prioridade", "priority"],
  type: ["tipo", "type"],
  location: ["localizacao", "local", "location"],
  status: ["status", "situacao", "estado"],
};

function findColumns(header: string[]) {
  const norm = header.map(normalize);
  const map: Partial<Record<keyof typeof COLUMN_ALIASES, number>> = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    const idx = norm.findIndex((h) => aliases.includes(h));
    if (idx >= 0) map[field as keyof typeof COLUMN_ALIASES] = idx;
  }
  return map;
}

/** Converte datas nos formatos ISO, "dd/mm/aaaa hh:mm[:ss]" e "aaaa-mm-dd hh:mm". */
export function parseDate(v: string | undefined | null): Date | null {
  if (!v) return null;
  const s = v.trim();
  if (!s) return null;
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (br) {
    const [, d, m, y, hh = "0", mm = "0", ss = "0"] = br;
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const date = new Date(year, Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const [, y, m, d, hh = "0", mm = "0", ss = "0"] = iso;
    return new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss));
  }
  const date = new Date(s);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseNumber(v: string | undefined): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v.trim().replace(/\./g, "").replace(",", "."));
  if (Number.isFinite(n)) return n;
  const n2 = Number(v.trim());
  return Number.isFinite(n2) ? n2 : null;
}

export interface CsvImportResult {
  dataset: Dataset;
  imported: number;
  skipped: number;
  /** Quantos chamados receberam o valor de substituição de 30 min na primeira resposta. */
  firstResponseDefaults: number;
}

export function importTicketsFromCsv(text: string, label = "Importação CSV"): CsvImportResult {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("O arquivo não contém linhas de dados.");
  const cols = findColumns(rows[0]);
  if (cols.openedAt == null) {
    throw new Error(
      "Coluna de abertura não reconhecida (ex.: 'Data de abertura', 'Abertura', 'Opened').",
    );
  }
  const get = (r: string[], f: keyof typeof COLUMN_ALIASES) =>
    cols[f] != null ? (r[cols[f]!]?.trim() ?? "") : "";
  const tickets: Ticket[] = [];
  let skipped = 0;
  let defaults = 0;
  let autoId = 1;
  for (const r of rows.slice(1)) {
    const opened = parseDate(get(r, "openedAt"));
    if (!opened) {
      skipped++;
      continue;
    }
    const solved = parseDate(get(r, "solvedAt"));
    const solutionHours = solved
      ? Math.max(0, Math.round(hoursBetween(opened, solved) * 100) / 100)
      : null;
    let fr = parseNumber(get(r, "firstResponseMin"));
    if (fr == null || fr < 0) {
      fr = DEFAULT_FIRST_RESPONSE_MIN;
      defaults++;
    }
    const idNum = parseNumber(get(r, "id"));
    tickets.push({
      id: idNum != null ? Math.trunc(idNum) : autoId++,
      title: get(r, "title") || "Chamado",
      openedAt: opened.toISOString(),
      firstResponseMin: fr,
      solutionHours,
      status: solved ? "Solucionado" : "Em aberto",
      team: get(r, "team") || "Sistemas",
      technician: get(r, "technician") || "Não atribuído",
      category: get(r, "category") || "Sem categoria",
      client: get(r, "client") || "Sem cliente",
      requester: get(r, "requester") || null,
      priority: priorityLabel(get(r, "priority")),
      type: typeLabel(get(r, "type")),
      location: get(r, "location") || null,
      // O importador CSV atual não popula o histórico de reabertura.
      reopened: null,
    });
  }
  const times = tickets.map((t) => new Date(t.openedAt).getTime());
  const now = new Date().toISOString();
  return {
    dataset: {
      source: "csv",
      label,
      referenceDate: now,
      coverageStart: times.length ? new Date(Math.min(...times)).toISOString() : null,
      syncedAt: now,
      tickets,
    },
    imported: tickets.length,
    skipped,
    firstResponseDefaults: defaults,
  };
}

// ---------------------------------------------------------------------------
// Exportação CSV (ponto e vírgula + BOM UTF-8)
// ---------------------------------------------------------------------------

function escapeCell(v: unknown): string {
  if (v == null) return "";
  let s = typeof v === "number" ? String(v).replace(".", ",") : String(v);
  // texto iniciado por = + - @ viraria fórmula no Excel (ex.: título de um chamado);
  // números e percentuais, como -30,77%, ficam como estão
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d.,\s]*%?$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(escapeCell).join(";")).join("\r\n");
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  downloadBlob(new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" }), filename);
}
