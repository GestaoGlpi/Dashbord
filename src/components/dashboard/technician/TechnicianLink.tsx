import { useDashboard } from "../shared";

export const normName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

/** Nome do técnico que abre a página dele (texto simples quando não há chamados dele no painel). */
export function TechnicianLink({
  name,
  onBeforeOpen,
}: {
  name: string;
  /** Ex.: fechar a gaveta de detalhes. */
  onBeforeOpen?: () => void;
}) {
  const { knownTechnicians, openTechnician } = useDashboard();
  const known = knownTechnicians.get(normName(name));
  if (!known) return <>{name}</>;
  return (
    <button
      type="button"
      title={`Ver a página de ${known}`}
      onClick={() => {
        onBeforeOpen?.();
        openTechnician(known);
      }}
      className="max-w-full truncate rounded text-left underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      {name}
    </button>
  );
}
