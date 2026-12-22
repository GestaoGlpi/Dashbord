import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { nextSort, type SortDir, type SortState } from "@/lib/glpi/table-view";
import { cn } from "@/lib/utils";

/** Cabeçalho de coluna que ordena ao clicar (terceiro clique volta à ordem original). */
export function SortableTH({
  id,
  sort,
  onSort,
  align = "left",
  /** Primeiro clique: números do maior para o menor, textos de A a Z. */
  first = align === "right" ? "desc" : "asc",
  className,
  title,
  children,
}: {
  id: string;
  sort: SortState | null;
  onSort: (s: SortState | null) => void;
  align?: "left" | "right";
  first?: SortDir;
  className?: string;
  title?: string;
  children: React.ReactNode;
}) {
  const dir = sort?.column === id ? sort.dir : null;
  const Icon = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={cn(
        "px-3 py-2 align-bottom font-medium",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onSort(nextSort(sort, id, first))}
        title={title ?? "Ordenar"}
        className={cn(
          "group/sort inline-flex items-end align-bottom gap-1 rounded leading-tight transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
          align === "right" && "flex-row-reverse text-right",
          dir && "text-foreground",
        )}
      >
        <span>{children}</span>
        <Icon
          aria-hidden
          className={cn(
            "h-3 w-3 shrink-0 transition-opacity",
            dir ? "opacity-100" : "opacity-0 group-hover/sort:opacity-50",
          )}
        />
      </button>
    </th>
  );
}
