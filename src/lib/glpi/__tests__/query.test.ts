import { describe, expect, it } from "vitest";
import {
  applyQuery,
  looksLikeSql,
  parseQuery,
  QueryError,
  textMatcher,
  ticketNumber,
} from "../query";
import type { Ticket } from "../types";

const REF = "2026-12-01T00:00:00.000Z";
const t = (p: Partial<Ticket>): Ticket => ({
  id: 1,
  title: "Sem internet",
  openedAt: "2026-11-10T10:00:00.000Z",
  firstResponseMin: 10,
  solutionHours: 5,
  status: "Solucionado",
  team: "Sistemas",
  technician: "Ana",
  category: "Rede",
  client: "Hotel Sol",
  ...p,
});
const list = [
  t({ id: 1 }),
  t({
    id: 2,
    status: "Em aberto",
    solutionHours: null,
    team: "Inovação",
    category: "ERP",
    client: "Resort Lagoa",
  }),
  t({ id: 3, solutionHours: 50, firstResponseMin: 90, team: "Infraestrutura" }),
];
const ids = (q: string) => applyQuery(list, q, REF).map((x) => x.id);

describe("linguagem de pesquisa", () => {
  it("status e sla", () => expect(ids("status:aberto sla:fora")).toEqual([2]));
  it("comparação numérica", () => {
    expect(ids("solucao:>48")).toEqual([3]);
    expect(ids("resposta:>60")).toEqual([3]);
  });
  it("OR", () => expect(ids("equipe:Sistemas OR equipe:Inovação")).toEqual([1, 2]));
  it("aspas e exclusão", () => expect(ids('cliente:"Hotel Sol" -categoria:Rede')).toEqual([]));
  it("texto livre", () => expect(ids("lagoa")).toEqual([2]));
  it("número com #", () => {
    expect(ids("#2")).toEqual([2]);
    expect(ids("id:#2")).toEqual([2]);
    expect(["39168", " #39168 ", "# 39168", "rede 5", "#"].map(ticketNumber)).toEqual([
      39168,
      39168,
      39168,
      null,
      null,
    ]);
  });
  it("busca simples: sem acento, em qualquer ordem e com #", () => {
    const found = (q: string) => list.filter(textMatcher(q)).map((x) => x.id);
    expect(found("inovacao resort")).toEqual([2]);
    expect(found("INOVAÇÃO lagoa")).toEqual([2]);
    expect(found("#3")).toEqual([3]);
    expect(found("# 3")).toEqual([3]);
    expect(found("resort rede")).toEqual([]);
    expect(found("")).toEqual([1, 2, 3]);
  });
  it("datas", () => expect(ids("data:>=2026-11-10 mes:2026-11")).toEqual([1, 2, 3]));
  it("erros amigáveis", () => {
    expect(() => parseQuery('cliente:"Hotel')).toThrow(QueryError);
    expect(() => parseQuery("foo:bar")).toThrow(/Campo desconhecido/);
    expect(() => applyQuery(list, "status:xyz", REF)).toThrow(QueryError);
  });
  it("detecta SQL", () => {
    expect(looksLikeSql("SELECT * FROM glpi_tickets")).toBe(true);
    expect(looksLikeSql("status:aberto")).toBe(false);
  });
});
