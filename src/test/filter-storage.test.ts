import { describe, expect, it } from "vitest";
import { decodeFilters, encodeFilters } from "@/lib/filter-storage";
import { EMPTY_FILTERS } from "@/lib/glpi/types";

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
