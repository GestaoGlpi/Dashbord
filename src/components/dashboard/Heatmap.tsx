import { prettyColumn, toNumber, type JsonCell } from "@/lib/glpi/json-source";
import { formatCell } from "./ResultTable";

/**
 * Mapa de calor: uma linha por rótulo e uma célula por coluna numérica. Um só tom, do claro ao
 * escuro, com o número em cada célula (a cor nunca é a única informação).
 */
export function Heatmap({
  rows,
  label,
  columns,
}: {
  rows: Record<string, JsonCell | boolean>[];
  label: string;
  columns: string[];
}) {
  const max = Math.max(0, ...rows.flatMap((r) => columns.map((c) => toNumber(r[c]) ?? 0)));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
      <table className="num w-full min-w-[720px] table-fixed border-separate border-spacing-0.5 text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="w-20 text-left font-normal">{prettyColumn(label)}</th>
            {columns.map((c) => (
              <th key={c} scope="col" className="pb-1 font-normal">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <th scope="row" className="whitespace-nowrap text-left font-normal">
                {formatCell(r[label])}
              </th>
              {columns.map((c) => {
                const n = toNumber(r[c]) ?? 0;
                const share = max ? n / max : 0;
                return (
                  <td
                    key={c}
                    title={`${formatCell(r[label])}, ${c}: ${formatCell(n)}`}
                    className="h-9 rounded text-center"
                    style={{
                      background: n
                        ? `color-mix(in oklab, var(--brand) ${Math.round(12 + share * 88)}%, var(--card))`
                        : "var(--muted)",
                      color: share > 0.75 ? "var(--brand-foreground)" : "var(--foreground)",
                    }}
                  >
                    {n ? formatCell(n) : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        Menos
        <span
          aria-hidden
          className="h-2 w-28 rounded"
          style={{
            background:
              "linear-gradient(to right, color-mix(in oklab, var(--brand) 12%, var(--card)), var(--brand))",
          }}
        />
        Mais
      </div>
    </div>
  );
}
