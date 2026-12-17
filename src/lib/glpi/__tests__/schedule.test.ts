import { describe, expect, it } from "vitest";
import {
  buildScheduledSummary,
  isDue,
  lastOccurrence,
  newSchedule,
  type ReportSchedule,
} from "../schedule";
import type { Ticket } from "../types";

const s = (p: Partial<ReportSchedule>): ReportSchedule => ({ ...newSchedule(), id: "s1", ...p });

describe("frequência de relatórios (Brasília, UTC-3)", () => {
  it("diária", () => {
    const now = new Date("2026-12-17T12:30:00Z"); // 09:30 BRT
    expect(lastOccurrence(s({ frequency: "daily", time: "08:00" }), now).toISOString()).toBe(
      "2026-12-17T11:00:00.000Z",
    );
    expect(lastOccurrence(s({ frequency: "daily", time: "10:00" }), now).toISOString()).toBe(
      "2026-12-16T13:00:00.000Z",
    );
  });
  it("semanal", () => {
    const now = new Date("2026-12-17T12:30:00Z"); // quinta
    expect(
      lastOccurrence(s({ frequency: "weekly", weekday: 1, time: "08:00" }), now).toISOString(),
    ).toBe("2026-12-14T11:00:00.000Z");
  });
  it("mensal ajusta para o último dia", () => {
    const now = new Date("2027-02-28T12:00:00Z");
    expect(
      lastOccurrence(s({ frequency: "monthly", monthDay: 31, time: "08:00" }), now).toISOString(),
    ).toBe("2027-02-28T11:00:00.000Z");
  });
  it("devida só na última hora e sem registro", () => {
    const sch = s({ frequency: "daily", time: "08:00" });
    expect(isDue(sch, [], new Date("2026-12-17T11:20:00Z"))?.toISOString()).toBe(
      "2026-12-17T11:00:00.000Z",
    );
    expect(isDue(sch, [], new Date("2026-12-17T12:20:00Z"))).toBeNull();
    expect(
      isDue(
        sch,
        [{ scheduleId: "s1", occurrence: "2026-12-17T11:00:00.000Z" }],
        new Date("2026-12-17T11:20:00Z"),
      ),
    ).toBeNull();
    expect(isDue({ ...sch, active: false }, [], new Date("2026-12-17T11:20:00Z"))).toBeNull();
  });
});

describe("resumo agendado", () => {
  it("últimos 30 dias, denominador = todos", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const mk = (id: number, daysAgo: number, solutionHours: number | null): Ticket => ({
      id,
      title: "t",
      openedAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
      firstResponseMin: 10,
      solutionHours,
      status: solutionHours == null ? "Em aberto" : "Solucionado",
      team: "A",
      technician: "x",
      category: "Rede",
      client: "c",
    });
    const r = buildScheduledSummary([mk(1, 1, 2), mk(2, 2, 30), mk(3, 3, null), mk(4, 40, 1)], now);
    expect(r.total).toBe(3);
    expect(r.withinSlaPct).toBeCloseTo(33.33, 1);
    expect(r.criticalCategories).toEqual(["Rede"]);
  });
});
