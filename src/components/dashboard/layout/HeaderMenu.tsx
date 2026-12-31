import { FileDown, FileSpreadsheet, Moon, MoreHorizontal, Printer, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import { Spinner } from "@/components/ui/misc";
import type { ScreenCsv } from "../shared";

/** Ações secundárias do cabeçalho: exportações e tema. */
export function HeaderMenu({
  periodLabel,
  exporting,
  onExportExcel,
  onExportPdf,
  csv,
  csvHint,
  theme,
  onToggleTheme,
}: {
  periodLabel: string;
  exporting: boolean;
  onExportExcel: () => void;
  onExportPdf: () => void;
  /** Lista da tela atual; null quando ela não tem uma lista própria. */
  csv: ScreenCsv | null;
  /** Onde está o CSV quando a tela não tem uma lista própria. */
  csvHint: string;
  theme: string;
  onToggleTheme: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8"
          disabled={exporting}
          title="Exportar e preferências"
          aria-label="Exportar e preferências"
        >
          {exporting ? <Spinner /> : <MoreHorizontal />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Exportar</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onExportExcel}>
          <FileSpreadsheet />
          <span>
            Excel executivo
            <span className="block text-[11px] text-muted-foreground">{periodLabel}</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onExportPdf}>
          <Printer /> PDF
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!csv || csv.empty} onSelect={() => csv?.run()}>
          <FileDown /> CSV {csv?.label}
          {(!csv || csv.empty) && (
            <span className="ml-auto text-[11px]">{csv ? "lista vazia" : csvHint}</span>
          )}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onToggleTheme}>
          {theme === "dark" ? <Sun /> : <Moon />}
          {theme === "dark" ? "Usar tema claro" : "Usar tema escuro"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
