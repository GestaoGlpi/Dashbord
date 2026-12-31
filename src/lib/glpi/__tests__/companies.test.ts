import { describe, expect, it } from "vitest";
import {
  companyName,
  companyNames,
  companyOf,
  formatCompanies,
  parseCompanies,
} from "../companies";

describe("nome da empresa pelo e-mail", () => {
  it("tira o que não é nome e junta os endereços da mesma empresa", () => {
    const cases: Record<string, string> = {
      "hotelsol.com.br": "Hotelsol",
      "pontestur.com.br": "Pontestur",
      "acme.ccom.br": "Acme",
      "grupoaurora.com": "Grupo Aurora",
      "fornecedores.grupoaurora.com": "Grupo Aurora",
      "xyz.com.br": "XYZ",
      "lagoa.br": "Lagoa",
      "viagens-pa.com.br": "Viagens PA",
      "aurora.co": "Aurora",
      "acme.onmicrosoft.com": "Acme",
    };
    for (const [domain, name] of Object.entries(cases)) expect(companyName(domain)).toBe(name);
  });
  it("não mexe no que não é final de e-mail", () => {
    expect(companyName(companyOf("Ana@gmail.com"))).toBe("ana@gmail.com");
    expect(companyName("Hotel Sol")).toBe("Hotel Sol");
    expect(companyName("")).toBe("");
  });
  it("vale o nome corrigido pelo administrador", () => {
    const list = parseCompanies("acoazul.com.br = Aço Azul\n\n@rbv.com.br = Rio Bom Viagens");
    expect(companyName("acoazul.com.br", companyNames(list))).toBe("Aço Azul");
    expect(companyName("rbv.com.br", companyNames(list))).toBe("Rio Bom Viagens");
    expect(parseCompanies(formatCompanies(list))).toEqual(list);
    expect(() => parseCompanies("sem nome")).toThrow(/final do e-mail = Nome/);
  });
});
