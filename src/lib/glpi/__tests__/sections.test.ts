import { describe, expect, it } from "vitest";
import { addToSection, groupSections, moveWidget, shiftSection } from "../sections";
import { newMetricWidget, type Widget } from "../widgets";

const c = (id: string): Widget => newMetricWidget({ id });
const s = (id: string): Widget => ({ id, kind: "section", title: id });
const ids = (l: Widget[]) => l.map((w) => w.id).join(" ");
const list = [c("a"), s("S1"), c("b"), c("c"), s("S2"), c("d")];

describe("seções do painel", () => {
  it("agrupa; painel sem seções continua um grupo só", () => {
    expect(groupSections(list).map((g) => [g.section?.id ?? null, ids(g.items)])).toEqual([
      [null, "a"],
      ["S1", "b c"],
      ["S2", "d"],
    ]);
    expect(groupSections([c("a"), c("b")])).toHaveLength(1);
    expect(groupSections([s("S1")])).toHaveLength(1);
    expect(groupSections([])).toEqual([]);
  });
  it("mover gráfico: sobre outro gráfico ou para o começo de uma seção", () => {
    expect(ids(moveWidget(list, "d", "b"))).toBe("a S1 d b c S2");
    expect(ids(moveWidget(list, "b", "c"))).toBe("a S1 c b S2 d");
    expect(ids(moveWidget(list, "a", "S2"))).toBe("S1 b c S2 a d");
    expect(ids(moveWidget(list, "d", "S1"))).toBe("a S1 d b c S2");
    expect(moveWidget(list, "x", "a")).toBe(list);
  });
  it("mover seção leva os gráficos; os sem seção ficam no topo", () => {
    expect(ids(moveWidget(list, "S2", "S1"))).toBe("a S2 d S1 b c");
    expect(ids(moveWidget(list, "S2", "a"))).toBe("a S2 d S1 b c");
    expect(ids(moveWidget(list, "S1", "d"))).toBe("a S2 d S1 b c");
    expect(moveWidget(list, "S1", "b")).toBe(list);
    expect(ids(shiftSection(list, "S1", 1))).toBe("a S2 d S1 b c");
    expect(shiftSection(list, "S1", -1)).toBe(list);
    const only = [s("S1"), c("b"), s("S2"), c("d")];
    expect(ids(moveWidget(only, "S2", "S1"))).toBe("S2 d S1 b");
  });
  it("inclui no fim da seção", () => {
    expect(ids(addToSection(list, c("n"), "S1"))).toBe("a S1 b c n S2 d");
    expect(ids(addToSection(list, c("n"), "S2"))).toBe("a S1 b c S2 d n");
    expect(ids(addToSection(list, c("n"), null))).toBe("a S1 b c S2 d n");
  });
});
