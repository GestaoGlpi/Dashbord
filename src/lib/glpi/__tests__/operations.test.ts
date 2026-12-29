import { describe, expect, it } from "vitest";
import { importTicketsFromCsv, parseCsv, toCsv } from "../csv";
import { executiveSummaryRows } from "../executive-export";
import { glpiTicketUrl, paginate } from "../operations";
import { mapGlpiRow } from "../glpi-mapping";

describe("link GLPI", () => {
  it("aceita HTTP/HTTPS e usa o ID", () => {
    expect(glpiTicketUrl("https://glpi.x.com.br", 42)).toBe(
      "https://glpi.x.com.br/front/ticket.form.php?id=42",
    );
    expect(glpiTicketUrl("https://glpi.x.com.br/glpi/apirest.php", 7)).toBe(
      "https://glpi.x.com.br/glpi/front/ticket.form.php?id=7",
    );
    expect(glpiTicketUrl("javascript:alert(1)", 1)).toBeNull();
    expect(glpiTicketUrl("", 1)).toBeNull();
  });
});

describe("paginação", () => {
  it("25 por página", () => {
    const r = paginate(
      Array.from({ length: 60 }, (_, i) => i),
      3,
    );
    expect(r.pages).toBe(3);
    expect(r.items).toEqual([50, 51, 52, 53, 54, 55, 56, 57, 58, 59]);
  });
});

describe("CSV", () => {
  it("aspas, aspas escapadas e quebras de linha", () => {
    expect(parseCsv('a;b\n"x;1";"di ""z""\nlinha"\n')).toEqual([
      ["a", "b"],
      ["x;1", 'di "z"\nlinha'],
    ]);
  });
  it("importa com aliases e substituições", () => {
    const csv =
      "ID,Título,Data de abertura,Data de solução,Equipe,Solicitante\n10,Sem rede,10/11/2026 08:00,10/11/2026 10:30,Sistemas,RH\n11,,inválida,,,\n12,Impressora,2026-11-11 09:00,,,\n";
    const r = importTicketsFromCsv(csv);
    expect(r.imported).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.firstResponseDefaults).toBe(2);
    const [a, b] = r.dataset.tickets;
    expect(a.solutionHours).toBe(2.5);
    expect(a.status).toBe("Solucionado");
    expect(a.requester).toBe("RH");
    expect(b.status).toBe("Em aberto");
    expect(b.technician).toBe("Não atribuído");
    expect(b.category).toBe("Sem categoria");
    expect(b.reopened).toBeNull();
  });
  it("exige coluna de abertura", () => {
    expect(() => importTicketsFromCsv("id,titulo\n1,x")).toThrow(/abertura/);
  });
  it("exporta com ; e BOM", () => {
    // texto que o Excel leria como fórmula sai como texto; números e percentuais não mudam
    expect(toCsv(["t"], [["=1+1"], ["@soma"], ["-30,77%"], ["+48,4%"], ["-"], [-2.5]])).toBe(
      "\uFEFFt\r\n'=1+1\r\n'@soma\r\n-30,77%\r\n+48,4%\r\n-\r\n-2,5",
    );
    const out = toCsv(["a", "b"], [["x;y", 1.5]]);
    expect(out.startsWith("\uFEFF")).toBe(true);
    expect(out).toContain('"x;y";1,5');
  });
});

describe("mapeamento API GLPI", () => {
  it("converte linha de busca", () => {
    const t = mapGlpiRow({
      1: "Sem rede",
      2: 99,
      12: 5,
      15: "2026-11-10 08:00:00",
      17: "2026-11-10 12:00:00",
      8: "Raiz > Sistemas",
      80: "Raiz > Hotel Sol",
      150: 0,
    });
    expect(t).toMatchObject({
      id: 99,
      status: "Solucionado",
      solutionHours: 4,
      team: "Sistemas",
      client: "Hotel Sol",
      firstResponseMin: 30,
      reopened: null,
    });
  });
});

describe("Excel executivo", () => {
  it("resumo informa indisponibilidade de reabertura", () => {
    const rows = executiveSummaryRows({
      tickets: [],
      referenceDate: "2026-12-01T00:00:00Z",
      periodLabel: "dez/26",
    });
    expect(rows.find((r) => r[0] === "Reabertura")?.[1]).toMatch(/Indisponível/);
  });
});

import { mapSqlRow } from "../glpi-mapping";

describe("mapeamento do banco do GLPI", () => {
  const row = {
    id: 501,
    name: "Sem rede",
    date: "2026-11-10 08:00:00",
    solvedate: "2026-11-10 12:30:00",
    date_mod: "2026-11-10 12:30:00",
    status: 6,
    takeintoaccount_delay_stat: 1200,
    time_to_resolve: "2026-11-10 12:00:00",
    team: "Sistemas",
    technician: "Ana Ribeiro",
    category: "Rede",
    client: "Hotel Sol",
    requester: "RH",
    refused_solutions: 1,
    solutions: 2,
  };
  it("converte linha, reabertura e prazo do SLA", () => {
    const t = mapSqlRow(row)!;
    expect(t).toMatchObject({
      id: 501,
      status: "Solucionado",
      solutionHours: 4.5,
      firstResponseMin: 20,
      reopened: true,
      team: "Sistemas",
    });
    expect(t.openedAt).toBe("2026-11-10T11:00:00.000Z");
    expect(t.dueAt).toBe("2026-11-10T15:00:00.000Z");
  });
  it("sem SLA do GLPI e sem técnico", () => {
    const t = mapSqlRow(
      {
        ...row,
        status: 2,
        solvedate: null,
        time_to_resolve: null,
        technician: "",
        refused_solutions: 0,
        solutions: 0,
      },
      "-03:00",
      false,
    )!;
    expect(t).toMatchObject({
      status: "Em aberto",
      solutionHours: null,
      technician: "Não atribuído",
      reopened: false,
      dueAt: null,
    });
  });
});

import { normalizeGlpiBaseUrl } from "../operations";

describe("URL base do GLPI colada por engano", () => {
  it("link do PowerDash vira o endereço do GLPI (sem token)", () => {
    expect(
      normalizeGlpiBaseUrl(
        "https://glpi.x.com/plugins/powerdash/front/ajax/graphic.json.php?token=abc",
      ),
    ).toBe("https://glpi.x.com");
    expect(
      glpiTicketUrl(
        "https://glpi.x.com/plugins/powerdash/front/ajax/graphic.json.php?token=abc",
        9,
      ),
    ).toBe("https://glpi.x.com/front/ticket.form.php?id=9");
  });
  it("API, index e subpasta", () => {
    expect(normalizeGlpiBaseUrl("https://x.com/glpi/apirest.php/initSession")).toBe(
      "https://x.com/glpi",
    );
    expect(normalizeGlpiBaseUrl("https://x.com/glpi/index.php")).toBe("https://x.com/glpi");
    expect(normalizeGlpiBaseUrl("https://x.com/glpi/front/ticket.php?is_deleted=0")).toBe(
      "https://x.com/glpi",
    );
    expect(normalizeGlpiBaseUrl("javascript:alert(1)")).toBeNull();
  });
});
