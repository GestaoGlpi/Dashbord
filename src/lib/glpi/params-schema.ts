import { z } from "zod";

const text = z.string().max(200).nullable();

/** Filtros do painel enviados às funções do servidor (variáveis de SQL/URL e recorte de JSON). */
export const paramsInput = z
  .object({
    inicio: z.string().max(30).nullable(),
    fim: z.string().max(30).nullable(),
    equipe: text,
    tecnico: text,
    categoria: text,
    cliente: text,
    prioridade: text,
    tipo: text,
    localizacao: text,
  })
  .partial()
  .optional();
