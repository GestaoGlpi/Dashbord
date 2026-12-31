import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CommandPalette } from "@/components/dashboard/CommandPalette";
import { QueryTab } from "@/components/dashboard/QueryTab";
import { DashboardProvider, type DashboardContextValue } from "@/components/dashboard/shared";
import type { Ticket } from "@/lib/glpi/types";

vi.mock("@/hooks/use-workspace", () => ({
  useWorkspaceDoc: () => ({ data: null }),
  useSaveDoc: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
}));

vi.mock("@/lib/workspace", () => ({ recordActivity: vi.fn() }));

const ticket = (id: number, title: string): Ticket => ({
  id,
  title,
  openedAt: "2026-07-10T13:00:00.000Z",
  firstResponseMin: 10,
  solutionHours: 5,
  status: "Solucionado",
  team: "Sistemas",
  technician: "Ana",
  category: "Rede",
  client: "Hotel Sol",
});
const all = [ticket(39168, "Impressão da nota"), ticket(40001, "Acesso ao sistema")];

const registerCsv = vi.fn();
const show = (initialText = "") =>
  render(
    <DashboardProvider
      value={
        {
          // só o 40001 está dentro dos filtros do topo
          tickets: [all[1]],
          allTickets: all,
          dataset: { source: "glpi-api", coverageStart: "2026-07-01T13:00:00.000Z" },
          referenceDate: "2026-12-31T12:00:00.000Z",
          glpiBaseUrl: "https://glpi.exemplo.com",
          knownTechnicians: new Map(),
          registerCsv,
          isAdmin: false,
        } as unknown as DashboardContextValue
      }
    >
      <QueryTab initialText={initialText} />
    </DashboardProvider>,
  );
const type = (v: string) =>
  fireEvent.change(screen.getByPlaceholderText(/número/), { target: { value: v } });

describe("Pesquisa de chamados", () => {
  it("pelo número, acha mesmo fora dos filtros do topo", () => {
    show();
    expect(screen.queryByText("Impressão da nota")).toBeNull();
    type("#39168");
    expect(screen.getByText("Impressão da nota")).toBeInTheDocument();
    expect(screen.getByText(/está fora dos filtros escolhidos/)).toBeInTheDocument();
  });

  it("por texto, avisa que há chamados fora dos filtros e mostra ao clicar", () => {
    show("nota impressao");
    expect(screen.queryByText("Impressão da nota")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Procurar em todos/ }));
    expect(screen.getByText("Impressão da nota")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover Em todos os chamados" }));
    expect(screen.queryByText("Impressão da nota")).toBeNull();
  });

  it("quando não existe no painel, diz o que fica de fora e leva ao GLPI", () => {
    show("99999");
    expect(screen.getByText(/nem fora dos filtros/)).toBeInTheDocument();
    expect(screen.getByText(/sem técnico.*antes de 01\/07\/2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /99999 no GLPI/ })).toHaveAttribute(
      "href",
      expect.stringContaining("99999"),
    );
  });

  it("o CSV do menu acompanha a lista da tela e some ao sair", () => {
    const { unmount } = show();
    expect(registerCsv).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: "da pesquisa", empty: false }),
    );
    type("99999");
    expect(registerCsv).toHaveBeenLastCalledWith(expect.objectContaining({ empty: true }));
    unmount();
    expect(registerCsv).toHaveBeenLastCalledWith(null);
  });

  it("o Buscar do topo leva o texto para a Pesquisa", async () => {
    const search = vi.fn();
    render(
      <CommandPalette open onOpenChange={() => undefined} commands={[]} onSearchTickets={search} />,
    );
    const input = screen.getByPlaceholderText(/Buscar chamados/);
    fireEvent.change(input, { target: { value: "39168" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await vi.waitFor(() => expect(search).toHaveBeenCalledWith("39168"));
  });
});
