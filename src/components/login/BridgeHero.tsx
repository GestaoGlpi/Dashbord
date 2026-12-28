import * as React from "react";
import { cn } from "@/lib/utils";

/** Lado esquerdo da entrada: a ponte do logo em 3D, com o desenho plano no lugar enquanto carrega. */
export function BridgeHero() {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    // no celular o painel não aparece: não baixa a cena
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    let stop: (() => void) | undefined;
    let gone = false;
    import("./bridge-scene")
      .then(({ mountBridgeScene }) => {
        if (gone || !canvas.current) return;
        stop = mountBridgeScene(canvas.current, {
          still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onReady: () => setReady(true),
        });
      })
      // sem WebGL (ou sem rede para o arquivo): fica o desenho plano
      .catch(() => undefined);
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  return (
    <div className="relative hidden overflow-hidden bg-[#0b1a0e] text-white lg:block">
      <FlatBridge className={cn("transition-opacity duration-700", ready && "opacity-0")} />
      <canvas
        ref={canvas}
        aria-hidden
        className={cn(
          "absolute inset-0 h-full w-full transition-opacity duration-1000",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
      <div className="relative p-10 xl:p-12">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="h-10 w-10 rounded-lg" />
          <div className="leading-tight">
            <div className="font-display text-xl font-bold">PontesTur</div>
            <div className="text-sm text-white/70">Painel Executivo GLPI</div>
          </div>
        </div>
        <div className="mt-10 max-w-lg xl:mt-14">
          <h2 className="font-display text-4xl font-semibold leading-[1.1] xl:text-5xl">
            O suporte técnico em números claros.
          </h2>
          <p className="mt-3 max-w-sm text-base text-white/75">
            Prazos, equipes e clientes no mesmo lugar, direto do GLPI.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Versão plana, no traço do logo. */
function FlatBridge({ className }: { className?: string }) {
  const posts = [-150, -100, -50, 0, 50, 100, 150];
  return (
    <svg
      aria-hidden
      viewBox="-300 -330 600 520"
      preserveAspectRatio="xMidYMid slice"
      className={cn("absolute inset-0 h-full w-full", className)}
      fill="none"
      stroke="#e9efe6"
      strokeOpacity={0.45}
      strokeWidth={5}
      strokeLinecap="round"
    >
      <path d="M-200 0 Q0 -200 200 0" />
      <path d="M-420 0 H420" />
      {posts.map((x) => (
        <path key={x} strokeWidth={2.5} d={`M${x} 0 V${-100 * (1 - (x / 200) ** 2)}`} />
      ))}
      <path strokeOpacity={0.14} d="M-200 14 Q0 214 200 14" />
    </svg>
  );
}
