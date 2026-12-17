import * as React from "react";
import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-auto">
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  );
}
export const THead = (p: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <thead
    {...p}
    className={cn(
      "sticky top-0 z-[1] bg-muted/95 text-left text-[11px] uppercase tracking-wider text-muted-foreground backdrop-blur",
      p.className,
    )}
  />
);
export const TBody = (p: React.HTMLAttributes<HTMLTableSectionElement>) => <tbody {...p} />;
export const TR = (p: React.HTMLAttributes<HTMLTableRowElement>) => (
  <tr
    {...p}
    className={cn(
      "border-b border-border/70 transition-colors last:border-0 hover:bg-brand-soft/50",
      p.className,
    )}
  />
);
export const TH = (p: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th {...p} className={cn("whitespace-nowrap px-3 py-2 font-medium", p.className)} />
);
export const TD = (p: React.TdHTMLAttributes<HTMLTableCellElement>) => (
  <td {...p} className={cn("px-3 py-2 align-top", p.className)} />
);
