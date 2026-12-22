import * as React from "react";
import * as Popover from "@radix-ui/react-popover";
import { Bookmark, Check, ChevronDown, Plus, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { useViews } from "@/hooks/use-views";
import { newId } from "@/lib/glpi/widgets";
import { sameView, type SavedView } from "@/lib/views";
import { cn } from "@/lib/utils";

/** Visões salvas: abre com um clique uma combinação de aba, painel e filtros. */
export function SavedViews({
  current,
  onApply,
  isAdmin,
}: {
  current: Pick<SavedView, "tab" | "panelId" | "filters">;
  onApply: (v: SavedView) => void;
  isAdmin: boolean;
}) {
  const { mine, shared, save, remove } = useViews();
  const [open, setOpen] = React.useState(false);
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState("");
  const [forAll, setForAll] = React.useState(false);
  const active = [...mine, ...shared].find((v) => sameView(v, current));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await save.mutateAsync({
        shared: forAll,
        view: { id: newId("v"), name: name.trim(), ...current },
      });
      toast.success(forAll ? "Visão salva para todos." : "Visão salva.");
      setNaming(false);
      setName("");
      setForAll(false);
    } catch (err: any) {
      toast.error(err?.message ?? String(err));
    }
  };

  const item = (v: SavedView, isShared: boolean) => (
    <div key={v.id} className="group/view flex items-center rounded-lg hover:bg-muted">
      <button
        onClick={() => {
          onApply(v);
          setOpen(false);
        }}
        className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-sm"
      >
        <Check
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-brand",
            active?.id === v.id ? "opacity-100" : "opacity-0",
          )}
        />
        <span className="truncate">{v.name}</span>
        {isShared && (
          <UsersRound
            className="h-3 w-3 shrink-0 text-muted-foreground"
            aria-label="Compartilhada com todos"
          />
        )}
      </button>
      {(!isShared || isAdmin) && (
        <button
          onClick={() =>
            remove.mutate(
              { shared: isShared, id: v.id },
              { onError: (e) => toast.error((e as Error).message) },
            )
          }
          title="Excluir visão"
          aria-label={`Excluir visão ${v.name}`}
          className="mr-1 rounded p-1.5 text-muted-foreground opacity-100 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover/view:opacity-100 lg:opacity-0"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setNaming(false);
      }}
    >
      <Popover.Trigger asChild>
        <button
          className="inline-flex h-8 max-w-52 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
          title="Visões salvas"
        >
          <Bookmark className={cn("h-3.5 w-3.5 shrink-0", active && "fill-current text-brand")} />
          <span className="truncate">{active?.name ?? "Visões"}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-72 rounded-xl border bg-card p-1.5 shadow-hover animate-scale-in"
        >
          <div className="max-h-64 overflow-y-auto">
            {mine.map((v) => item(v, false))}
            {shared.map((v) => item(v, true))}
            {!mine.length && !shared.length && !naming && (
              <p className="px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
                Salve a aba e os filtros atuais para abrir com um clique, por exemplo “Infra – este
                mês”.
              </p>
            )}
          </div>
          <div className="mt-1 border-t pt-1.5">
            {naming ? (
              <form onSubmit={submit} className="space-y-2 p-1.5">
                <Input
                  autoFocus
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Infra – este mês"
                  aria-label="Nome da visão"
                />
                {isAdmin && (
                  <label className="flex items-center gap-2 text-xs">
                    <Switch checked={forAll} onCheckedChange={setForAll} /> Compartilhar com todos
                  </label>
                )}
                <div className="flex justify-end gap-1.5">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" size="sm" disabled={!name.trim() || save.isPending}>
                    {save.isPending && <Spinner />} Salvar
                  </Button>
                </div>
              </form>
            ) : (
              <button
                onClick={() => setNaming(true)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-muted"
              >
                <Plus className="h-3.5 w-3.5" /> Salvar visão atual
              </button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
