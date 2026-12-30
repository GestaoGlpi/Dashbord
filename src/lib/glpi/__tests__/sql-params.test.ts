import { describe, expect, it } from "vitest";
import { bindParams, bindUrlParams, paramsFromFilters, usedParams } from "../sql-params";
import { paramsInput } from "../params-schema";
import { EMPTY_FILTERS } from "../types";

describe("variáveis de filtro", () => {
  it("derivadas dos filtros do painel", () => {
    expect(paramsFromFilters({ ...EMPTY_FILTERS, months: ["2026-11", "2026-10"] }, [])).toEqual({
      inicio: "2026-10-01 00:00:00",
      fim: "2026-11-30 23:59:59",
      equipe: null,
      tecnico: null,
      categoria: null,
      cliente: null,
      prioridade: null,
      tipo: null,
      localizacao: null,
    });
    const p = paramsFromFilters(
      { ...EMPTY_FILTERS, range: { start: "2026-12-01", end: "2026-12-10" }, team: "Sistemas" },
      [],
    );
    expect(p.inicio).toBe("2026-12-01 00:00:00");
    expect(p.equipe).toBe("Sistemas");
    expect(paramsFromFilters(EMPTY_FILTERS, ["2025-01", "2026-02"]).fim).toBe(
      "2026-02-28 23:59:59",
    );
  });
  it("meses alternados vão em lista; seguidos e intervalos, não", () => {
    const p = paramsFromFilters({ ...EMPTY_FILTERS, months: ["2026-11", "2026-09"] }, []);
    // {inicio} e {fim} continuam cobrindo do primeiro ao último mês
    expect(p).toMatchObject({
      inicio: "2026-09-01 00:00:00",
      fim: "2026-11-30 23:59:59",
      meses: ["2026-09", "2026-11"],
    });
    expect(paramsInput.parse(p)).toEqual(p);
    expect(paramsInput.safeParse({ meses: ["setembro"] }).success).toBe(false);
    const range = { start: "2026-09-10", end: "2026-11-05" };
    for (const f of [
      { months: ["2027-01", "2026-12"] },
      { months: ["2026-11"] },
      { months: [] },
      { months: ["2026-09", "2026-11"], range },
    ])
      expect(
        paramsFromFilters({ ...EMPTY_FILTERS, ...f }, ["2026-01", "2026-05"]),
      ).not.toHaveProperty("meses");
  });
  it("troca variáveis por parâmetros, ignorando texto entre aspas", () => {
    const r = bindParams(
      "SELECT '{inicio}' AS x FROM t WHERE d BETWEEN {inicio} AND {fim} AND ({equipe} IS NULL OR g = {equipe})",
      {
        inicio: "a",
        fim: "b",
        equipe: null,
      },
    );
    expect(r.sql).toBe(
      "SELECT '{inicio}' AS x FROM t WHERE d BETWEEN ? AND ? AND (? IS NULL OR g = ?)",
    );
    expect(r.values).toEqual(["a", "b", null, null]);
    expect(usedParams("x {fim} '{cliente}'")).toEqual(["fim"]);
  });
  it("valores maliciosos nunca entram no texto da SQL", () => {
    const r = bindParams("WHERE g = {equipe}", { equipe: "x' OR 1=1 --" });
    expect(r.sql).toBe("WHERE g = ?");
    expect(r.values).toEqual(["x' OR 1=1 --"]);
  });
  it("variáveis em URLs", () => {
    expect(
      bindUrlParams("https://x/g?de={inicio}&eq={equipe}&cl={cliente}", {
        inicio: "2026-12-01 00:00:00",
        equipe: "Service Desk",
        cliente: null,
      }),
    ).toBe("https://x/g?de=2026-12-01&eq=Service%20Desk&cl=");
  });
});
