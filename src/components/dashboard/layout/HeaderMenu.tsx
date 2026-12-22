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

/** Ações secundárias do cabeçalho: exportações e tema. */
export function HeaderMenu({
  periodLabel,
  exporting,
  onExportExcel,
  onExportPdf,
  onExportCsv,
  csvDisabled,
  theme,
  onToggleTheme,
}: {
  periodLabel: string;
  exporting: boolean;
  onExportExcel: () => void;
  onExportPdf: () => void;
  onExportCsv: () => void;
  csvDisabled: boolean;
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
        <DropdownMenuLabel>Exportar · {periodLabel}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onExportExcel}>
          <FileSpreadsheet /> Excel executivo
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onExportPdf}>
          <Printer /> PDF
        </DropdownMenuItem>
        <DropdownMenuItem disabled={csvDisabled} onSelect={onExportCsv}>
          <FileDown /> CSV
          {csvDisabled && <span className="ml-auto text-[11px]">na própria aba</span>}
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
