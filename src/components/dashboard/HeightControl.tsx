import { useEffect, useState } from "react";
import { HEIGHT_PRESETS, normalizeHeight } from "@/lib/glpi/widgets";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Atalhos de altura + campo personalizado (aplicado com Enter ou ao sair do campo). */
export function HeightControl({
  value,
  onChange,
}: {
  value: number;
  onChange: (h: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const apply = () => {
    const h = normalizeHeight(text);
    if (h == null) setText(String(value));
    else onChange(h);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {HEIGHT_PRESETS.map((p) => (
        <button
          key={p.value}
          type="button"
          onClick={() => onChange(p.value)}
          className={cn(
            "rounded-md border px-2.5 py-1 text-xs",
            value === p.value ? "border-brand bg-brand-soft text-brand" : "hover:bg-muted",
          )}
        >
          {p.label} <span className="text-muted-foreground">{p.value}px</span>
        </button>
      ))}
      <div className="flex items-center gap-1">
        <Input
          aria-label="Altura personalizada em pixels"
          className="h-8 w-24"
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={apply}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
        />
        <span className="text-xs text-muted-foreground">px</span>
      </div>
    </div>
  );
}
