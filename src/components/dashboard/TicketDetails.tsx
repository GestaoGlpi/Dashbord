import * as React from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Megaphone,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { downloadBlob, downloadCsv } from "@/lib/glpi/csv";
import { buildTicketsWorkbook, XLSX_MIME } from "@/lib/glpi/executive-export";
import { fmtDateTime, isLate } from "@/lib/glpi/metrics";
import { EXPORT_HEADER, exportRows, glpiTicketUrl, paginate } from "@/lib/glpi/operations";
import type { Ticket } from "@/lib/glpi/types";
import { recordActivity } from "@/lib/workspace";
import { useChargeConfig, useChargeRecords } from "@/hooks/use-charges";
import { assessTicket } from "@/lib/glpi/charges";
import { cn, plural } from "@/lib/utils";
import { ChargeLevelBadge, LastChargeLabel, levelBorder } from "./charges/ChargeBadge";
import { useCharge } from "./charges/ChargeDialog";
import { useDashboard } from "./shared";
import { TechnicianLink } from "./technician/TechnicianLink";

interface DetailsState {
  title: string;
  description?: string;
  tickets: Ticket[];
}

const DetailsContext = React.createContext<(s: DetailsState) => void>(() => undefined);

/** Abre a gaveta de detalhamento a partir de gráficos de métricas e KPIs. */
export function useTicketDetails() {
  return React.useContext(DetailsContext);
}

export function TicketDetailsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<DetailsState | null>(null);
  return (
    <DetailsContext.Provider value={setState}>
      {children}
      <TicketDetailsDrawer state={state} onClose={() => setState(null)} />
    </DetailsContext.Provider>
  );
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 60) || "chamados";

function TicketDetailsDrawer({
  state,
  onClose,
}: {
  state: DetailsState | null;
  onClose: () => void;
}) {
  const { referenceDate, glpiBaseUrl, priority } = useDashboard();
  const chargeCfg = useChargeConfig();
  const { byTicket } = useChargeRecords();
  const charge = useCharge();
  const now = React.useMemo(() => Date.now(), [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const [page, setPage] = React.useState(1);
  React.useEffect(() => setPage(1), [state]);
  const sorted = React.useMemo(
    () => [...(state?.tickets ?? [])].sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
    [state],
  );
  const { items, pages, page: p } = paginate(sorted, page, 25);

  const exportCsv = () => {
    if (!state) return;
    downloadCsv(`${slug(state.title)}.csv`, EXPORT_HEADER, exportRows(sorted, referenceDate));
    void recordActivity("export_csv", state.title, { rows: sorted.length });
  };
  const exportXlsx = async () => {
    if (!state) return;
    try {
      const buf = await buildTicketsWorkbook(sorted, referenceDate, state.title);
      downloadBlob(new Blob([buf], { type: XLSX_MIME }), `${slug(state.title)}.xlsx`);
      void recordActivity("export_excel", state.title, { rows: sorted.length });
    } catch (e: any) {
      toast.error(`Falha ao gerar Excel: ${e?.message ?? e}`);
    }
  };

  return (
    <Dialog open={!!state} onOpenChange={(o) => !o && onClose()}>
      <DialogContent side="right">
        <DialogHeader>
          <DialogTitle>{state?.title}</DialogTitle>
          <DialogDescription>
            {plural(sorted.length, "chamado")}
            {state?.description ? ` · ${state.description}` : ""}
          </DialogDescription>
          <div className="flex flex-wrap gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={exportCsv} disabled={!sorted.length}>
              <Download /> CSV
            </Button>
            <Button size="sm" variant="outline" onClick={exportXlsx} disabled={!sorted.length}>
              <FileSpreadsheet /> Excel
            </Button>
            {!glpiBaseUrl && (
              <span className="self-center text-xs text-muted-foreground">
                Configure a URL base do GLPI para abrir os chamados.
              </span>
            )}
          </div>
        </DialogHeader>
        <DialogBody className="p-0">
          {!sorted.length ? (
            <p className="p-6 text-sm text-muted-foreground">Nenhum chamado para este item.</p>
          ) : (
            // largura mínima: no celular a tabela rola de lado e o título continua legível
            <Table className="min-w-[760px] table-fixed">
              <colgroup>
                <col className="w-[86px]" />
                <col />
                <col className="w-[22%]" />
                <col className="w-[118px]" />
                <col className="w-[92px]" />
                <col className="w-[150px]" />
              </colgroup>
              <THead>
                <tr>
                  <TH>Nº</TH>
                  <TH>Chamado</TH>
                  <TH>Equipe · Técnico</TH>
                  <TH>Abertura</TH>
                  <TH className="text-right">Tempo</TH>
                  <TH>Situação</TH>
                </tr>
              </THead>
              <TBody>
                {items.map((t) => {
                  const url = glpiTicketUrl(glpiBaseUrl, t.id);
                  const late = isLate(t, referenceDate);
                  const solved = t.solutionHours != null && t.status === "Solucionado";
                  const hours = solved
                    ? (t.solutionHours as number)
                    : Math.max(
                        0,
                        (new Date(referenceDate).getTime() - new Date(t.openedAt).getTime()) /
                          3_600_000,
                      );
                  const assessment = assessTicket(t, chargeCfg, now, priority);
                  return (
                    <TR key={t.id} className={cn(!solved && levelBorder(assessment.level))}>
                      <TD className="num align-top">
                        {url ? (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                            title="Abrir no GLPI"
                          >
                            {t.id} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          t.id
                        )}
                      </TD>
                      <TD className="min-w-0">
                        <div className="truncate font-medium" title={t.title}>
                          {t.title}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {t.category}
                          {t.requester ? ` · ${t.requester}` : ""}
                          {t.client ? ` · ${t.client}` : ""}
                          {t.priority ? ` · Prioridade ${t.priority.toLowerCase()}` : ""}
                        </div>
                      </TD>
                      <TD className="min-w-0">
                        <div className="truncate">{t.team}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          <TechnicianLink name={t.technician} onBeforeOpen={onClose} />
                        </div>
                      </TD>
                      <TD className="text-xs">
                        <div>{fmtDateTime(t.openedAt).split(",")[0]}</div>
                        <div className="text-muted-foreground">
                          {fmtDateTime(t.openedAt).split(",")[1]?.trim()}
                        </div>
                      </TD>
                      <TD className="text-right">
                        <div className="num font-semibold">
                          {hours.toFixed(1).replace(".", ",")} h
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {solved ? "solução" : "em aberto"}
                        </div>
                      </TD>
                      <TD>
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={solved ? "success" : "warning"}>
                            {solved ? "Solucionado" : "Em aberto"}
                          </Badge>
                          <Badge variant={late ? "danger" : "success"}>
                            SLA {late ? "fora" : "dentro"}
                          </Badge>
                          <ChargeLevelBadge assessment={assessment} />
                          {assessment.level !== "ok" && (
                            <button
                              type="button"
                              onClick={() => charge({ items: [{ ticket: t, assessment }] })}
                              className="inline-flex items-center gap-1 rounded-md text-xs font-medium text-brand hover:underline"
                              title={assessment.reasons.map((r) => r.text).join("\n")}
                            >
                              <Megaphone className="h-3 w-3" /> Cobrar
                            </button>
                          )}
                          <LastChargeLabel record={byTicket.get(t.id)} cfg={chargeCfg} />
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </DialogBody>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t p-3 text-sm">
            <span className="text-muted-foreground">
              Página {p} de {pages}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={p <= 1} onClick={() => setPage(p - 1)}>
                <ChevronLeft /> Anterior
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={p >= pages}
                onClick={() => setPage(p + 1)}
              >
                Próxima <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
