import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CornerDownLeft, Search } from "lucide-react";
import { ticketNumber } from "@/lib/glpi/query";
import { cn } from "@/lib/utils";

export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: React.ReactNode;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Paleta de comandos (Ctrl/⌘ + K): navegação e ações rápidas pelo teclado. */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
  onSearchTickets,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  commands: Command[];
  /** Leva o texto digitado para a Pesquisa de chamados. */
  onSearchTickets: (text: string) => void;
}) {
  const [q, setQ] = React.useState("");
  const [index, setIndex] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (open) {
      setQ("");
      setIndex(0);
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const nq = norm(q.trim());
    if (!nq) return commands;
    const found = commands.filter((c) =>
      nq.split(/\s+/).every((w) => norm(`${c.label} ${c.group} ${c.keywords ?? ""}`).includes(w)),
    );
    const text = q.trim();
    const tickets: Command = {
      id: "search-tickets",
      label:
        ticketNumber(text) != null ? `Abrir na Pesquisa: ${text}` : `Procurar chamados: ${text}`,
      group: "Chamados",
      icon: <Search />,
      run: () => onSearchTickets(text),
    };
    // um número é quase sempre um chamado: vem primeiro
    return ticketNumber(text) != null ? [tickets, ...found] : [...found, tickets];
  }, [q, commands, onSearchTickets]);
  React.useEffect(() => setIndex(0), [q]);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onOpenChange(false);
    setTimeout(c.run, 10);
  };

  const groups: { name: string; items: { c: Command; i: number }[] }[] = [];
  filtered.forEach((c, i) => {
    let g = groups.find((x) => x.name === c.group);
    if (!g) groups.push((g = { name: c.group, items: [] }));
    g.items.push({ c, i });
  });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm animate-fade-in" />
        <DialogPrimitive.Content
          className="fixed left-1/2 top-[14vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border bg-card shadow-hover animate-scale-in focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(filtered[index]);
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">Paleta de comandos</DialogPrimitive.Title>
          <div className="flex items-center gap-3 border-b px-4">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar chamados, telas, técnicos e ações…"
              className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded-md border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>
          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-2">
            {!filtered.length && (
              <div className="p-8 text-center text-sm text-muted-foreground">Nenhum resultado.</div>
            )}
            {groups.map((g) => (
              <div key={g.name} className="mb-1">
                <div className="px-2.5 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                  {g.name}
                </div>
                {g.items.map(({ c, i }) => (
                  <button
                    key={c.id}
                    data-index={i}
                    onMouseMove={() => setIndex(i)}
                    onClick={() => run(c)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4",
                      i === index ? "bg-brand-soft text-brand" : "text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-7 w-7 place-items-center rounded-md",
                        i === index
                          ? "bg-brand text-brand-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {c.icon}
                    </span>
                    <span className="flex-1">{c.label}</span>
                    {c.shortcut && (
                      <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {c.shortcut}
                      </kbd>
                    )}
                    {i === index && <CornerDownLeft className="opacity-60" />}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 border-t bg-muted/50 px-4 py-2 text-[11px] text-muted-foreground">
            <span>
              <kbd className="rounded border bg-card px-1">↑</kbd>{" "}
              <kbd className="rounded border bg-card px-1">↓</kbd> navegar
            </span>
            <span>
              <kbd className="rounded border bg-card px-1">↵</kbd> executar
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
