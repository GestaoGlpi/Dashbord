/**
 * Empresa pelo final do e-mail: "ana@hotelsol.com.br" → "Hotelsol". O administrador corrige os nomes
 * que ficarem estranhos em Configurações → Dados ("final do e-mail = Nome").
 */

/** Provedores usados por qualquer pessoa: não identificam a empresa. */
const PUBLIC_MAIL =
  /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|me|uol|bol|terra|ig)\.com(\.br)?$/;

/** Final do e-mail ("ana@acme.com.br" → "acme.com.br"); provedor público mantém o endereço. */
export function companyOf(email: string): string {
  const e = email.trim().toLowerCase();
  const domain = e.split("@")[1] ?? "";
  return PUBLIC_MAIL.test(domain) ? e : domain;
}

export interface CompanyEntry {
  domain: string;
  name: string;
}

/** Partes que não são o nome. "ccom" é o erro de digitação mais comum de "com". */
const SUFFIX = new Set(
  "com ccom net org gov edu adv ind eng med agr coop tur srv art inf jus leg mp tec emp eco tv log imb co onmicrosoft".split(
    " ",
  ),
);

const capital = (w: string) =>
  w.length <= 3 || !/[aeiou]/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1);
/** "grupoaurora" → "Grupo Aurora"; sigla curta fica em maiúsculas. */
const word = (w: string) =>
  /^grupo.{3,}/.test(w) ? `Grupo ${w[5].toUpperCase()}${w.slice(6)}` : capital(w);

export const companyNames = (list: CompanyEntry[] | undefined): Map<string, string> =>
  new Map((list ?? []).map((c) => [c.domain.trim().toLowerCase(), c.name.trim()]));

/** Nome para exibir. O que não é um final de e-mail volta como está. */
export function companyName(domain: string, names?: Map<string, string>): string {
  const d = domain.trim().toLowerCase();
  const chosen = names?.get(d);
  if (chosen) return chosen;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return domain.trim();
  const parts = d.split(".").slice(0, -1);
  while (parts.length > 1 && SUFFIX.has(parts[parts.length - 1])) parts.pop();
  return parts[parts.length - 1].split("-").filter(Boolean).map(word).join(" ") || d;
}

/** Lista digitada, uma linha por empresa: "hotelsol.com.br = Hotelsol". */
export function parseCompanies(text: string): CompanyEntry[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [domain, name, ...rest] = line.split("=").map((x) => x.trim());
      if (!domain || !name || rest.length)
        throw new Error(`Nomes das empresas: escreva "final do e-mail = Nome" na linha "${line}".`);
      return { domain: domain.replace(/^.*@/, "").toLowerCase(), name };
    });
}
export const formatCompanies = (list: CompanyEntry[] | undefined) =>
  (list ?? []).map((c) => `${c.domain} = ${c.name}`).join("\n");
