import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/utils";
import { Input, Textarea } from "./input";
import { Select } from "./select";

const CONTROLS: unknown[] = [Input, Textarea, Select];

/** Dá ao campo o nome do rótulo visível (leitores de tela). */
function named(children: React.ReactNode, label: React.ReactNode) {
  return typeof label === "string" &&
    React.isValidElement<{ "aria-label"?: string }>(children) &&
    CONTROLS.includes(children.type) &&
    !children.props["aria-label"]
    ? React.cloneElement(children, { "aria-label": label })
    : children;
}

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root className={cn("text-sm font-medium leading-none", className)} {...props} />
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {named(children, label)}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
