import * as React from "react";

/** Anima a transição entre valores numéricos (respeita redução de movimento). */
export function useAnimatedNumber(
  target: number | null | undefined,
  duration = 700,
): number | null {
  const [value, setValue] = React.useState<number | null>(target ?? null);
  const from = React.useRef<number>(target ?? 0);
  React.useEffect(() => {
    if (target == null || !Number.isFinite(target)) {
      setValue(null);
      return;
    }
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = from.current;
    if (reduce || start === target) {
      from.current = target;
      setValue(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(start + (target - start) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = target;
    };
  }, [target, duration]);
  return value;
}

export function AnimatedNumber({
  value,
  format,
}: {
  value: number | null | undefined;
  format: (v: number | null) => string;
}) {
  const v = useAnimatedNumber(value);
  return <>{format(v)}</>;
}
