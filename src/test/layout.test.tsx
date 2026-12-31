import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DataIssue } from "@/components/dashboard/DataIssue";
import { sourceStatus } from "@/components/dashboard/layout/AppSidebar";

describe("DataIssue", () => {
  it("mostra só o resumo; a mensagem técnica aparece ao abrir os detalhes", () => {
    render(<DataIssue details="404 Not Found" />);
    expect(screen.queryByText("404 Not Found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Sem dados/ }));
    expect(screen.getByText("404 Not Found")).toBeInTheDocument();
  });
});

describe("situação da origem na barra lateral", () => {
  const now = new Date("2026-12-22T12:00:00Z").getTime();
  const ds = (source: "none" | "csv" | "glpi-sql", syncedAt: string | null = null) => ({
    source,
    syncedAt,
    tickets: [],
  });
  it("tudo certo só com carga recente e sem falha", () => {
    const fail = { message: "falhou", offline: false };
    expect(sourceStatus(ds("glpi-sql", "2026-12-22T11:50:00Z"), null, now).tone).toBe("ok");
    expect(sourceStatus(ds("glpi-sql", "2026-12-22T11:00:00Z"), null, now).tone).toBe("warn");
    expect(sourceStatus(ds("glpi-sql", "2026-12-22T11:50:00Z"), fail, now)).toMatchObject({
      tone: "warn",
      title: expect.stringContaining("falhou"),
    });
    expect(sourceStatus(ds("none"), null, now).label).toBe("Sem chamados");
    expect(sourceStatus(ds("csv"), null, now).label).toContain("CSV");
  });
});
