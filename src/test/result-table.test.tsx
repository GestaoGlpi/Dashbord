import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ResultTable, ticketsByIds } from "@/components/dashboard/ResultTable";
import { DashboardProvider, type DashboardContextValue } from "@/components/dashboard/shared";
import type { Ticket } from "@/lib/glpi/types";

// a gaveta de detalhes traz funções de servidor, que não interessam aqui
vi.mock("@/components/dashboard/TicketDetails", () => ({
  useTicketDetails: () => () => undefined,
}));

const ticket = (id: number) => ({ id, title: `Chamado ${id}` }) as Ticket;

describe("ticketsByIds", () => {
  it("mantém a ordem da lista de chamados e ignora números desconhecidos ou repetidos", () => {
    const list = [30, 10, 20].map(ticket);
    expect(ticketsByIds(list, [10, 99, 20, 30, 10]).map((t) => t.id)).toEqual([30, 10, 20]);
    expect(ticketsByIds(list, [])).toEqual([]);
  });
  it("uma lista nova não usa o índice da anterior", () => {
    expect(ticketsByIds([ticket(1)], [2])).toEqual([]);
    expect(ticketsByIds([ticket(1), ticket(2)], [2]).map((t) => t.id)).toEqual([2]);
  });
});

describe("ResultTable", () => {
  it("monta só as linhas da tela e da impressão até mostrar todas", () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({ Item: `Linha ${i}`, Total: i + 1 }));
    const ctx = { allTickets: [], tvMode: false } as unknown as DashboardContextValue;
    const { container } = render(
      <DashboardProvider value={ctx}>
        <ResultTable
          result={{ columns: ["Item", "Total"], rows }}
          ticketColumns={[]}
          baseUrl=""
          height={360}
        />
      </DashboardProvider>,
    );
    const mounted = () => container.querySelectorAll("tbody tr").length;
    expect(mounted()).toBe(20);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar as 60 linhas" }));
    expect(mounted()).toBe(60);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar menos" }));
    expect(mounted()).toBe(20);
  });
});
