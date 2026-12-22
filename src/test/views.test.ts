import { expect, it } from "vitest";
import { sameView, savedViewSchema } from "@/lib/views";

const v = { id: "1", name: "Infra", tab: "panels" as const, panelId: "p1", filters: "{}" };

it("visão salva: validação e correspondência com a tela", () => {
  expect(savedViewSchema.safeParse(v).success).toBe(true);
  expect(savedViewSchema.safeParse({ ...v, name: "  " }).success).toBe(false);
  expect(savedViewSchema.safeParse({ ...v, tab: "settings" }).success).toBe(false);
  expect(sameView(v, v)).toBe(true);
  expect(sameView(v, { ...v, panelId: "p2" })).toBe(false);
  // fora de Meus Painéis, o painel aberto não importa
  expect(sameView({ ...v, tab: "charges" }, { ...v, tab: "charges", panelId: "p2" })).toBe(true);
});
