import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Aviso compacto ("Sem dados", "Dados anteriores"…). A mensagem técnica completa fica num
 * balão de diagnóstico, aberto por clique ou teclado (funciona também no toque).
 */
export function DataIssue({
  label = "Sem dados",
  details,
  hint,
  tone = "muted",
  className,
}: {
  label?: string;
  /** Mensagem técnica original (ex.: "404 Not Found"). */
  details: string;
  /** Orientação em linguagem simples, acima dos detalhes. */
  hint?: React.ReactNode;
  tone?: "muted" | "warning";
  className?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          title="Ver detalhes"
          className={cn(
            "no-print inline-flex max-w-full items-center gap-1 rounded-md text-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
            tone === "warning" ? "text-warning" : "text-muted-foreground",
            className,
          )}
        >
          <CircleAlert className="h-3 w-3 shrink-0" />
          <span className="truncate">{label}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-xl border bg-card p-3 text-left text-xs shadow-hover animate-scale-in"
        >
          {hint && <p className="mb-2 leading-relaxed text-foreground">{hint}</p>}
          <p className="mb-1 font-medium text-muted-foreground">Detalhes</p>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted px-2.5 py-2 leading-relaxed text-muted-foreground">
            {details}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
