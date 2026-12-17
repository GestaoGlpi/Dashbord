import * as React from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileSpreadsheet } from "lucide-react";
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
import {
  EXPORT_HEADER,
  exportRows,
  glpiTicketUrl,
  paginate,
  ticketTimeLabel,
} from "@/lib/glpi/operations";
import type { Ticket } from "@/lib/glpi/types";
import { recordActivity } from "@/lib/workspace";
import { useDashboard } from "./shared";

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
  const { referenceDate, glpiBaseUrl } = useDashboard();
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
            {sorted.length} chamado(s){state?.description ? ` · ${state.description}` : ""}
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
            <Table>
              <THead>
                <tr>
                  <TH>Nº</TH>
                  <TH>Título</TH>
                  <TH>Requerente</TH>
                  <TH>Equipe</TH>
                  <TH>Técnico</TH>
                  <TH>Categoria</TH>
                  <TH>Abertura</TH>
                  <TH>Tempo</TH>
                  <TH>Status</TH>
                  <TH>SLA</TH>
                </tr>
              </THead>
              <TBody>
                {items.map((t) => {
                  const url = glpiTicketUrl(glpiBaseUrl, t.id);
                  const late = isLate(t, referenceDate);
                  return (
                    <TR key={t.id}>
                      <TD className="num">
                        {url ? (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-brand hover:underline"
                          >
                            {t.id} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          t.id
                        )}
                      </TD>
                      <TD className="min-w-48">{t.title}</TD>
                      <TD>{t.requester || "—"}</TD>
                      <TD>{t.team}</TD>
                      <TD>{t.technician}</TD>
                      <TD>{t.category}</TD>
                      <TD className="whitespace-nowrap">{fmtDateTime(t.openedAt)}</TD>
                      <TD className="num whitespace-nowrap">{ticketTimeLabel(t, referenceDate)}</TD>
                      <TD>
                        <Badge variant={t.status === "Solucionado" ? "success" : "warning"}>
                          {t.status}
                        </Badge>
                      </TD>
                      <TD>
                        <Badge variant={late ? "danger" : "success"}>
                          {late ? "Fora" : "Dentro"}
                        </Badge>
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
