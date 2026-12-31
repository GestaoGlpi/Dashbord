import { describe, expect, it } from "vitest";
import { emptyHistory, withHistory } from "../api-history";
import { F, formatRoster, mapGlpiRow, parseRoster, rosterTeams } from "../glpi-mapping";

const teams = rosterTeams(parseRoster("Ana Souza = Sistemas\n\n José  Reis=Infraestrutura "));
const names = new Map([
  [1, "Ana Souza"],
  [2, "Jose Reis"],
  [3, "Caio Lima"],
]);
const row = (technician: unknown) => ({
  [F.id]: 1,
  [F.openedAt]: "2026-11-03 10:00:00",
  [F.group]: "Outros",
  [F.technician]: technician,
});

describe("técnicos e equipes", () => {
  it("lê a lista e aponta a linha errada", () => {
    expect(formatRoster(parseRoster("Ana Souza=Sistemas\n"))).toBe("Ana Souza = Sistemas");
    expect(() => parseRoster("Ana Souza")).toThrow('"Ana Souza"');
    expect(rosterTeams([])).toBeNull();
  });

  it("a equipe vem do técnico e, com vários, vale quem está na lista", () => {
    expect(mapGlpiRow(row(2), { names, teams })?.team).toBe("Infraestrutura");
    expect(mapGlpiRow(row([3, 1]), { names, teams })).toMatchObject({
      technician: "Ana Souza",
      team: "Sistemas",
    });
    expect(mapGlpiRow(row([3, 1]), { names })).toMatchObject({
      technician: "Caio Lima",
      team: "Outros",
    });
  });

  it("equipe fora da lista não conta como transferência", () => {
    const at = (h: number) => Date.parse("2026-11-03T13:00:00Z") + h * 3_600_000;
    const h = {
      ...emptyHistory(null),
      teams: [
        { value: "+Suporte", at: at(0) },
        { value: "+INFRAESTRUTURA", at: at(1) },
        { value: "+Suporte", at: at(2) },
        { value: "+Sistemas", at: at(4) },
      ],
    };
    const t = mapGlpiRow(row(1), { names, teams })!;
    expect(
      withHistory(t, h, undefined, at(9), teams).hops!.map((x) => [x.from, x.to, x.hours]),
    ).toEqual([["INFRAESTRUTURA", "Sistemas", 3]]);
    expect(withHistory(t, h, undefined, at(9)).hops).toHaveLength(3);
  });

  it("quem está fora da lista não aparece nas transferências", () => {
    const at = (h: number) => Date.parse("2026-11-03T13:00:00Z") + h * 3_600_000;
    const h = {
      ...emptyHistory(null),
      people: [
        { value: "+Caio Lima", at: at(0) },
        { value: "+Ana Souza", at: at(1) },
        { value: "+Caio Lima", at: at(2) },
        { value: "+Jose Reis", at: at(3) },
      ],
    };
    const t = mapGlpiRow(row(1), { names, teams })!;
    expect(
      withHistory(t, h, undefined, at(9), teams).hops!.map((x) => [x.from, x.to, x.hours]),
    ).toEqual([["Ana Souza", "Jose Reis", 2]]);
    expect(withHistory(t, h, undefined, at(9)).hops).toHaveLength(3);
  });
});
