import { describe, expect, it } from "vitest";
import { elapsedHours, parseEvents, parseHops, pendingHours, wasReopened } from "../ticket-history";

const at = (s: string) => new Date(`${s}-03:00`).getTime();

describe("histórico do chamado", () => {
  it("lê nomes com vírgula, ordena e ignora um final cortado pelo banco", () => {
    const e = parseEvents(
      "+Redes, Cabos (4)|261103120000,+Sistemas (1)|261103100000,-Sistemas (1)|2611",
    );
    expect(e.map((x) => x.value)).toEqual(["+Sistemas (1)", "+Redes, Cabos (4)"]);
  });

  it("espera em aberto conta até agora e separa o que veio depois do prazo", () => {
    const e = parseEvents("2|261103100000,4|261103120000");
    expect(pendingHours(e, at("2026-11-03T18:00:00"), at("2026-11-03T16:00:00"))).toEqual({
      total: 6,
      late: 2,
      weekdays: 6,
    });
  });

  it("espera sem fim de semana", () => {
    // sexta 16:00 → segunda 10:00: 66 h corridas, 18 h em dias de semana
    const e = parseEvents("2|261106100000,4|261106160000,2|261109100000");
    expect(pendingHours(e, at("2026-11-10T10:00:00"), null)).toEqual({
      total: 66,
      late: 0,
      weekdays: 18,
    });
    // só no sábado
    const sab = parseEvents("4|261107100000,2|261107120000");
    expect(pendingHours(sab, at("2026-11-10T10:00:00"), null)).toMatchObject({
      total: 2,
      weekdays: 0,
    });
  });

  it("reabertura pela mudança de status", () => {
    expect(wasReopened(parseEvents("2|261103100000,5|261103110000,2|261103120000"))).toBe(true);
    // solucionado e depois fechado não é reabertura
    expect(wasReopened(parseEvents("2|261103100000,5|261103110000,6|261105110000"))).toBe(false);
  });

  it("transferência conta com ou sem retirar o anterior, mas não na abertura", () => {
    const end = at("2026-11-04T10:00:00");
    const abertura = "+A (1)|261103100000,-A (1)|261103100001,+B (2)|261103100001";
    expect(parseHops("Equipe", parseEvents(abertura), end)).toEqual([]);
    const troca = parseEvents("+A (1)|261103100000,+B (2)|261103130000,-A (1)|261103130000");
    expect(parseHops("Equipe", troca, end)).toMatchObject([{ from: "A", to: "B", hours: 3 }]);
  });

  it("passar pela Triagem ou por Outros não é transferência", () => {
    const end = at("2026-11-04T10:00:00");
    const hops = (text: string) => parseHops("Equipe", parseEvents(text), end);
    expect(
      hops("+Triagem (19)|261103100000,-Triagem (19)|261103110000,+Sistemas (24)|261103110000"),
    ).toEqual([]);
    expect(
      hops(
        "+Triagem (19)|261103100000,-Triagem (19)|261103110000,+Outros (32)|261103110000,-Outros (32)|261103140000,+Sistemas (24)|261103140000",
      ),
    ).toEqual([]);
    // devolvido à Triagem e de volta à mesma equipe
    const back =
      "+Sistemas (24)|261103100000,-Sistemas (24)|261103110000,+Triagem (19)|261103110000,-Triagem (19)|261103120000";
    expect(hops(`${back},+Sistemas (24)|261103120000`)).toEqual([]);
    // outra equipe assumiu: a troca é entre as duas que atendem
    expect(hops(`${back},+Infraestrutura (26)|261103120000`)).toMatchObject([
      { from: "Sistemas", to: "Infraestrutura", hours: 2 },
    ]);
  });

  it("regras de tempo: fim de semana exato e horas corridas", () => {
    // sexta 18:00 → segunda 09:00
    const a = at("2026-11-06T18:00:00");
    const b = at("2026-11-09T09:00:00");
    expect(elapsedHours(a, b, "corridas")).toBe(63);
    expect(elapsedHours(a, b, "uteis")).toBe(15);
  });
});
