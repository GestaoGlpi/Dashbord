import { describe, expect, it } from "vitest";
import { decodeFilters, encodeFilters, followCalendar, renameFilters } from "@/lib/filter-storage";
import { ALL, EMPTY_FILTERS, type Ticket } from "@/lib/glpi/types";

const DEC = ["2026-09", "2026-10", "2026-11", "2026-12"];
const JAN = [...DEC, "2027-01"];

describe("filtros guardados no navegador", () => {
  it("atalho de meses acompanha o calendário", () => {
    const raw = encodeFilters({ ...EMPTY_FILTERS, months: DEC.slice(-3), team: "Infra" }, DEC);
    expect(decodeFilters(raw, JAN)).toEqual({
      ...EMPTY_FILTERS,
      months: ["2026-11", "2026-12", "2027-01"],
      team: "Infra",
    });
  });
  it("meses avulsos, intervalo e todo o período ficam exatos", () => {
    for (const f of [
      { ...EMPTY_FILTERS, months: ["2026-09", "2026-11"], technician: "Ana" },
      { ...EMPTY_FILTERS, range: { start: "2026-11-01", end: "2026-11-15" }, category: "Rede" },
      { ...EMPTY_FILTERS, client: "Matriz" },
    ])
      expect(decodeFilters(encodeFilters(f, DEC), JAN)).toEqual(f);
  });
  it("conteúdo inválido é ignorado", () => {
    for (const raw of [null, "", "{", "{}", '{"v":1}', '{"v":1,"period":{"kind":"range"}}'])
      expect(decodeFilters(raw, DEC)).toBeNull();
  });
});

describe("virada do mês com a tela aberta", () => {
  it("últimos N meses passam para o novo calendário e continuam guardados como atalho", () => {
    for (const n of [1, 3]) {
      const f = { ...EMPTY_FILTERS, months: DEC.slice(-n), team: "Infra" };
      const next = followCalendar(f, DEC, JAN);
      expect(next).toEqual({ ...EMPTY_FILTERS, months: JAN.slice(-n), team: "Infra" });
      expect(JSON.parse(encodeFilters(next, JAN)).period).toEqual({ kind: "last", n });
    }
  });
  it("reconhece os meses em qualquer ordem e mais de um mês de diferença", () => {
    const f = { ...EMPTY_FILTERS, months: ["2026-12", "2026-10", "2026-11"] };
    expect(followCalendar(f, DEC, [...JAN, "2027-02"]).months).toEqual([
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
  it("meses avulsos, intervalo e todo o período não mudam", () => {
    for (const f of [
      { ...EMPTY_FILTERS, months: ["2026-09", "2026-12"] },
      { ...EMPTY_FILTERS, months: ["2026-09", "2026-10", "2026-11"] },
      { ...EMPTY_FILTERS, months: ["2026-11", "2026-12"] },
      { ...EMPTY_FILTERS, range: { start: "2026-12-01", end: "2026-12-31" } },
      EMPTY_FILTERS,
    ])
      expect(followCalendar(f, DEC, JAN)).toBe(f);
  });
  it("devolve o mesmo objeto quando só entram meses antigos ou o calendário está vazio", () => {
    const f = { ...EMPTY_FILTERS, months: DEC.slice(-3) };
    expect(followCalendar(f, DEC, ["2026-08", ...DEC])).toBe(f);
    expect(followCalendar(f, DEC, [])).toBe(f);
  });
});

describe("nomes antigos nos filtros guardados", () => {
  const t = (category: string, client: string) => ({ category, client }) as Ticket;
  const tickets = [
    t("Sistemas > Cadastro > Usuário", "Hotelsol"),
    t("Sistemas > Relatórios > Criação", "Hotelsol"),
    t("Sistemas > Ambientes > Criação", "Acme"),
  ];
  it("troca pelo nome completo, ou limpa quando valia para mais de uma", () => {
    const f = { ...EMPTY_FILTERS, category: "Usuário", client: "hotelsol.com.br" };
    expect(renameFilters(f, tickets)).toMatchObject({
      category: "Sistemas > Cadastro > Usuário",
      client: "Hotelsol",
    });
    expect(renameFilters({ ...EMPTY_FILTERS, category: "Criação" }, tickets).category).toBe(ALL);
  });
  it("não mexe no que está certo ou é desconhecido", () => {
    for (const p of [{ client: "Acme" }, { category: "Outra", client: "Outro" }, {}]) {
      const f = { ...EMPTY_FILTERS, ...p };
      expect(renameFilters(f, tickets)).toBe(f);
    }
  });
});
