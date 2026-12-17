import { computeKpis, countBy, fmtDateTime, fmtHours, fmtMinutes, fmtPct } from "./metrics";
import { EXPORT_HEADER, exportRows } from "./operations";
import type { Ticket } from "./types";

export interface ExecutiveExportInput {
  tickets: Ticket[];
  referenceDate: string;
  periodLabel: string;
  issuedAt?: Date;
}

/** Linhas da aba "Resumo de KPIs". */
export function executiveSummaryRows({
  tickets,
  referenceDate,
  periodLabel,
  issuedAt = new Date(),
}: ExecutiveExportInput) {
  const k = computeKpis(tickets, referenceDate);
  return [
    ["Período", periodLabel],
    ["Emissão", fmtDateTime(issuedAt.toISOString())],
    ["Total de chamados", k.total],
    ["% dentro do SLA (sobre solucionados)", fmtPct(k.slaPct)],
    ["Chamados fora do SLA", k.late],
    ["Chamados em aberto", k.open],
    ["Tempo médio de solução", fmtHours(k.avgSolutionHours)],
    ["Tempo médio de primeira resposta", fmtMinutes(k.avgFirstResponseMin)],
    [
      "Reabertura",
      k.reopenCoverage
        ? `${fmtPct(k.reopenPct)} (${k.reopened} chamados)`
        : "Indisponível — sem histórico de reabertura",
    ],
    ["Cobertura do histórico de reabertura", `${k.reopenCoverage} de ${k.total} chamados`],
  ] as (string | number)[][];
}

/** Gera o .xlsx executivo (Resumo de KPIs, Chamados por Equipe, Relação de Chamados). */
export async function buildExecutiveWorkbook(input: ExecutiveExportInput): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Painel Executivo GLPI PontesTur";
  wb.created = input.issuedAt ?? new Date();

  const style = (ws: import("exceljs").Worksheet) => {
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2D6A2E" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
    ws.columns.forEach((col) => {
      let max = 10;
      col.eachCell?.({ includeEmpty: false }, (c) => {
        max = Math.max(max, String(c.value ?? "").length + 2);
      });
      col.width = Math.min(max, 60);
    });
  };

  const s1 = wb.addWorksheet("Resumo de KPIs");
  s1.addRow(["Indicador", "Valor"]);
  executiveSummaryRows(input).forEach((r) => s1.addRow(r));
  style(s1);

  const s2 = wb.addWorksheet("Chamados por Equipe");
  s2.addRow(["Equipe", "Chamados"]);
  countBy(input.tickets, (t) => t.team).forEach((r) => s2.addRow([r.name, r.value]));
  style(s2);

  const s3 = wb.addWorksheet("Relação de Chamados");
  s3.addRow(EXPORT_HEADER);
  exportRows(input.tickets, input.referenceDate).forEach((r) => s3.addRow(r));
  style(s3);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Planilha simples com uma única aba (usada pela gaveta de detalhamento). */
export async function buildTicketsWorkbook(
  tickets: Ticket[],
  referenceDate: string,
  sheetName = "Chamados",
) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.addRow(EXPORT_HEADER);
  exportRows(tickets, referenceDate).forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: EXPORT_HEADER.length } };
  ws.columns.forEach((c) => (c.width = 18));
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
