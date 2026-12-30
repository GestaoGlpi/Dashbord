import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { TvHeader, tvStatus } from "@/components/dashboard/layout/TvHeader";

const NOW = new Date(2026, 11, 30, 14, 30).getTime();
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();

describe("situação no Modo TV", () => {
  const base = {
    lastUpdatedAt: NOW - 60_000,
    lastError: null,
    dataset: { source: "glpi-api" as const, syncedAt: minutesAgo(2) },
  };
  it("sem falha mostra só a última atualização", () => {
    expect(tvStatus(base, NOW)).toEqual({
      updated: "Última atualização: 14:29",
      offline: null,
      stale: null,
    });
  });
  it("com falha avisa de quando são os dados", () => {
    expect(tvStatus({ ...base, lastError: "falhou" }, NOW)).toMatchObject({
      updated: null,
      offline: "Sem conexão, dados de 14:29",
    });
  });
  it("avisa quando os chamados foram sincronizados há mais de 15 minutos, menos no CSV", () => {
    const stale = (source: "glpi-api" | "csv", min: number) =>
      tvStatus({ ...base, dataset: { source, syncedAt: minutesAgo(min) } }, NOW).stale;
    expect(stale("glpi-api", 15)).toBeNull();
    expect(stale("glpi-api", 20)).toBe("Última sincronização dos chamados: 14:10");
    expect(stale("glpi-api", 24 * 60)).toBe("Última sincronização dos chamados: 29/12 14:30");
    expect(stale("csv", 24 * 60)).toBeNull();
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
      lastUpdatedAt={null}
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
