import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Quantidade com a palavra no número certo: "1 chamado", "1.200 chamados". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
}
