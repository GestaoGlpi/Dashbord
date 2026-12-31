import { TriangleAlert } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { dataStatus, type RefreshError } from "@/lib/glpi/freshness";
import type { Dataset } from "@/lib/glpi/types";

/** Telas estreitas, onde o cabeçalho não mostra a hora dos dados: só aparece quando há problema. */
export function DataAgeBanner({
  dataset,
  error,
}: {
  dataset: Pick<Dataset, "source" | "syncedAt">;
  error: RefreshError | null;
}) {
  const now = useNow();
  const status = dataStatus(dataset, error, Math.max(now, Date.now()));
  if (status.tone !== "warn") return null;
  return (
    <p className="num flex items-center gap-1.5 mb-3 bg-warning-soft px-4 py-1.5 text-xs text-warning lg:hidden">
      <TriangleAlert className="h-3 w-3 shrink-0" /> {status.text}
    </p>
  );
}
