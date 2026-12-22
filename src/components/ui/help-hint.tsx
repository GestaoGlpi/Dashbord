import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { CircleHelp } from "lucide-react";

/** Ícone "?" com a orientação em um balão (clique, teclado ou toque). */
export function HelpHint({
  children,
  label = "Ajuda",
}: {
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          title={label}
          aria-label={label}
          className="no-print grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        >
          <CircleHelp className="h-4 w-4" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-xl border bg-card p-3 text-[13px] leading-relaxed text-muted-foreground shadow-hover animate-scale-in"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
