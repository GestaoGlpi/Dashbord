import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { TvHeader } from "@/components/dashboard/layout/TvHeader";
import { dataStatus, toRefreshError } from "@/lib/glpi/freshness";

const NOW = new Date(2026, 11, 30, 14, 30).getTime();
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();

describe("idade dos dados", () => {
  const at = (min: number, source: "glpi-api" | "csv" = "glpi-api") => ({
    source,
    syncedAt: minutesAgo(min),
  });
  it("mostra a hora da carga do GLPI e avisa depois de 15 minutos, menos no CSV", () => {
    expect(dataStatus(at(2), null, NOW)).toMatchObject({
      tone: "ok",
      text: "Dados do GLPI de 14:28",
    });
    expect(dataStatus(at(15), null, NOW).tone).toBe("ok");
    expect(dataStatus(at(20), null, NOW)).toMatchObject({
      tone: "warn",
      text: "Dados do GLPI de 14:10 · atrasados",
    });
    expect(dataStatus(at(24 * 60), null, NOW).text).toContain("29/12 14:30");
    expect(dataStatus(at(24 * 60, "csv"), null, NOW).tone).toBe("off");
  });
  it("só diz sem conexão quando é a rede; o resto é falha ao atualizar", () => {
    const text = (e: unknown) => dataStatus(at(2), toRefreshError(e), NOW).text;
    expect(text(new TypeError("Failed to fetch"))).toBe("Sem conexão · dados de 14:28");
    expect(text(new Error("Token do usuário incorreto."))).toBe(
      "Falha ao atualizar · dados de 14:28",
    );
    // a primeira leitura falhou: não é o mesmo que não ter chamados
    const none = { source: "none" as const, syncedAt: null };
    expect(dataStatus(none, toRefreshError(new Error("x")), NOW).tone).toBe("warn");
    expect(dataStatus(none, null, NOW).text).toBe("Sem chamados");
  });
});

describe("TvHeader", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const view = (intervalSec: number, refresh: () => Promise<void>) => (
    <TvHeader
      periodLabel="Dezembro"
      intervalSec={intervalSec}
      refreshing={false}
      refresh={refresh}
      lastError={null}
      dataset={{ source: "none", syncedAt: null }}
      onExit={() => undefined}
    />
  );
  const advance = (sec: number) => act(() => void vi.advanceTimersByTime(sec * 1000));

  it("segue o intervalo escolhido", () => {
    const refresh = vi.fn(async () => undefined);
    render(view(60, refresh));
    expect(screen.getByText("Atualiza em 1:00")).toBeInTheDocument();
    advance(59);
    expect(refresh).not.toHaveBeenCalled();
    advance(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith(true);
  });
  it("com a atualização automática desligada usa 5 minutos", () => {
    const refresh = vi.fn(async () => undefined);
    render(view(0, refresh));
    advance(299);
    expect(refresh).not.toHaveBeenCalled();
    advance(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
