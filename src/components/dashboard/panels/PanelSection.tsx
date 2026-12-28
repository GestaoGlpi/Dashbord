import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Spinner } from "@/components/ui/misc";
import type { SectionWidget } from "@/lib/glpi/widgets";
import { cn } from "@/lib/utils";

const CLOSED_KEY = "pontestur.secoes-fechadas";

/** Seções recolhidas, guardadas neste navegador. */
export function useClosedSections() {
  const [closed, setClosed] = React.useState<Set<string>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]");
      return new Set(Array.isArray(v) ? v : []);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) =>
    setClosed((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      localStorage.setItem(CLOSED_KEY, JSON.stringify(Array.from(next)));
      return next;
    });
  return [closed, toggle] as const;
}

/** Título de uma seção: recolhe, recebe gráficos arrastados e se move com todos os seus gráficos. */
export function SectionHeader({
  section,
  count,
  open,
  onToggle,
  canEdit,
  isFirst,
  isLast,
  dropTarget,
  drag,
  onAdd,
  onEdit,
  onShift,
  onRemove,
}: {
  section: SectionWidget;
  count: number;
  open: boolean;
  onToggle: () => void;
  canEdit: boolean;
  isFirst: boolean;
  isLast: boolean;
  dropTarget: boolean;
  drag: Pick<
    React.HTMLAttributes<HTMLDivElement>,
    "onDragStart" | "onDragEnter" | "onDragOver" | "onDragEnd" | "onDrop"
  >;
  onAdd: () => void;
  onEdit: () => void;
  onShift: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div
      {...drag}
      draggable={canEdit}
      className={cn(
        "group/section flex items-center gap-1 rounded-lg pt-2",
        dropTarget && "bg-brand-soft/60 ring-2 ring-brand",
      )}
    >
      <button
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-w-0 items-center gap-2 rounded-lg py-1 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
      >
        <ChevronDown
          className={cn(
            "no-print h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0">
          <span className="flex items-baseline gap-2">
            <span className="truncate font-display text-lg font-semibold leading-snug">
              {section.title}
            </span>
            {!open && (
              <span className="num shrink-0 text-xs text-muted-foreground">
                {count} {count === 1 ? "gráfico" : "gráficos"}
              </span>
            )}
          </span>
          {section.description && (
            <span className="block truncate text-[13px] text-muted-foreground">
              {section.description}
            </span>
          )}
        </span>
      </button>
      {canEdit && (
        <div className="no-print ml-auto flex items-center gap-0.5 transition-opacity focus-within:opacity-100 group-hover/section:opacity-100 has-[[data-state=open]]:opacity-100 lg:opacity-0">
          <GripVertical
            className="h-4 w-4 cursor-grab text-muted-foreground active:cursor-grabbing max-lg:hidden"
            aria-hidden
          />
          <Button size="sm" variant="ghost" onClick={onAdd}>
            <Plus /> Gráfico
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                title="Opções da seção"
                aria-label={`Opções da seção ${section.title}`}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil /> Renomear seção
              </DropdownMenuItem>
              <DropdownMenuItem disabled={isFirst} onSelect={() => onShift(-1)}>
                <ArrowUp /> Mover seção para cima
              </DropdownMenuItem>
              <DropdownMenuItem disabled={isLast} onSelect={() => onShift(1)}>
                <ArrowDown /> Mover seção para baixo
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={onRemove}
                className="data-[highlighted]:bg-danger-soft data-[highlighted]:text-danger"
              >
                <Trash2 /> Remover seção
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  );
}

/** Cria ou renomeia uma seção. */
export function SectionDialog({
  value,
  isNew,
  onClose,
  onSave,
}: {
  value: SectionWidget;
  isNew: boolean;
  onClose: () => void;
  onSave: (s: SectionWidget) => Promise<void>;
}) {
  const [title, setTitle] = React.useState(value.title);
  const [description, setDescription] = React.useState(value.description ?? "");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return toast.error("Informe o nome da seção.");
    setBusy(true);
    try {
      await onSave({ ...value, title: title.trim(), description: description.trim() || undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{isNew ? "Nova seção" : "Renomear seção"}</DialogTitle>
            <DialogDescription>
              Agrupa os gráficos do painel por assunto, como “SLA”, “Equipes” ou “Tempos”.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <Field label="Nome">
              <Input
                autoFocus
                value={title}
                maxLength={80}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="SLA"
              />
            </Field>
            <Field label="Descrição (opcional)">
              <Input
                value={description}
                maxLength={160}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />} {isNew ? "Criar seção" : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
