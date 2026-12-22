import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import * as Popover from "@radix-ui/react-popover";
import {
  Activity,
  Building2,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Command as CommandIcon,
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  Filter,
  GitCompare,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Tv,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
import { ChartActionsProvider } from "@/components/dashboard/ChartActions";
import { CommandPalette, type Command } from "@/components/dashboard/CommandPalette";
import { CompareTab } from "@/components/dashboard/CompareTab";
import { ExecutiveSummary } from "@/components/dashboard/ExecutiveSummary";
import { PanelsTab } from "@/components/dashboard/PanelsTab";
import { PeriodPicker } from "@/components/dashboard/PeriodPicker";
import { QueryTab } from "@/components/dashboard/QueryTab";
import { SettingsTab } from "@/components/dashboard/SettingsTab";
import {
  DashboardProvider,
  uniqueSorted,
  type CrossFilter,
  type DashboardContextValue,
} from "@/components/dashboard/shared";
import { TicketDetailsProvider } from "@/components/dashboard/TicketDetails";
import { AutoRefreshControl } from "@/components/dashboard/AutoRefreshControl";
import { ChargeProvider } from "@/components/dashboard/charges/ChargeDialog";
import { ChargesTab, useNow } from "@/components/dashboard/charges/ChargesTab";
import { useChargeConfig } from "@/hooks/use-charges";
import { chargeCandidates } from "@/lib/glpi/charges";
import { ActivityTab, UsersTab } from "@/components/dashboard/UsersTab";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown";
import { Notice, Skeleton, Spinner } from "@/components/ui/misc";
import { useAccess } from "@/hooks/use-access";
import {
  DEFAULT_REFRESH,
  useAutoRefreshPreference,
  useDashboardRefresh,
  type RefreshConfig,
} from "@/hooks/use-dashboard-refresh";
import { useTheme } from "@/hooks/use-theme";
import { useDataset, useWorkspaceDoc } from "@/hooks/use-workspace";
import { signOut } from "@/lib/access";
import { downloadBlob, downloadCsv } from "@/lib/glpi/csv";
import { buildExecutiveWorkbook, XLSX_MIME } from "@/lib/glpi/executive-export";
import {
  availableMonths,
  pickerMonths,
  describePeriod,
  filterTickets,
  fmtDateTime,
  fmtNumber,
} from "@/lib/glpi/metrics";
import { EXPORT_HEADER, exportRows } from "@/lib/glpi/operations";
import { ALL, EMPTY_FILTERS, type DashboardFilters } from "@/lib/glpi/types";
import { GROUP_BY_LABELS, groupKey } from "@/lib/glpi/widgets";
import { paramsFromFilters } from "@/lib/glpi/sql-params";
import { recordActivity } from "@/lib/workspace";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  component: DashboardPage,
});

type TabId = "panels" | "query" | "charges" | "compare" | "settings" | "users" | "activity";

const TABS: {
  id: TabId;
  label: string;
  description: string;
  icon: React.ReactNode;
  admin?: boolean;
}[] = [
  {
    id: "panels",
    label: "Meus Painéis",
    description: "Indicadores e painéis personalizados",
    icon: <LayoutDashboard />,
  },
  { id: "query", label: "Pesquisa", description: "Busca e filtros de chamados", icon: <Search /> },
  {
    id: "charges",
    label: "Cobranças",
    description: "Chamados parados, sem resposta ou com SLA em risco",
    icon: <Megaphone />,
  },
  { id: "compare", label: "Comparar", description: "Períodos A × B", icon: <GitCompare /> },
  {
    id: "settings",
    label: "Configurações",
    description: "Fontes de dados e integrações",
    icon: <Settings />,
    admin: true,
  },
  {
    id: "users",
    label: "Usuários",
    description: "Contas e permissões",
    icon: <Users />,
    admin: true,
  },
  {
    id: "activity",
    label: "Atividades",
    description: "Histórico de ações",
    icon: <Activity />,
    admin: true,
  },
];

const SOURCE_LABEL = {
  none: "Sem chamados",
  csv: "Importação CSV",
  "glpi-api": "API GLPI",
  "glpi-sql": "Banco GLPI",
} as const;
const TV_REFRESH_SECONDS = 300;
const SIDEBAR_KEY = "pontestur.sidebar";

function DashboardPage() {
  const { user, loading } = useAccess();
  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-muted-foreground">
        <Spinner /> Carregando…
      </div>
    );
  if (!user) return <SignedOut />;
  if (!user.role) return <PendingAccess name={user.label} />;
  return <Dashboard />;
}

function SignedOut() {
  const navigate = useNavigate();
  React.useEffect(() => {
    void navigate({ to: "/auth" });
  }, [navigate]);
  return null;
}

function PendingAccess({ name }: { name: string }) {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="surface max-w-md space-y-4 p-8 text-center animate-scale-in">
        <BrandMark className="justify-center" />
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-warning-soft text-warning">
          <UsersRound className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-semibold">Acesso aguardando liberação</h1>
        <p className="text-sm text-muted-foreground">
          Olá, {name}. Sua conta foi criada, mas ainda não possui perfil ativo. Peça a um
          administrador para liberar o seu acesso.
        </p>
        <Button
          variant="outline"
          onClick={async () => {
            await signOut();
            await navigate({ to: "/auth" });
          }}
        >
          <LogOut /> Sair
        </Button>
      </div>
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+|@/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function Dashboard() {
  const navigate = useNavigate();
  const { user, isAdmin } = useAccess();
  const { theme, toggle } = useTheme();
  const { dataset, isShared, isLoading } = useDataset();
  const refreshDoc = useWorkspaceDoc<RefreshConfig>("refresh_config");
  const refreshCfg = { ...DEFAULT_REFRESH, ...(refreshDoc.data?.data ?? {}) };
  const [tab, setTab] = React.useState<TabId>("panels");
  const [filters, setFilters] = React.useState<DashboardFilters>(EMPTY_FILTERS);
  const [crossFilters, setCrossFilters] = React.useState<CrossFilter[]>([]);
  const [tvMode, setTvMode] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(
    () => typeof localStorage !== "undefined" && localStorage.getItem(SIDEBAR_KEY) === "1",
  );
  const [mobileNav, setMobileNav] = React.useState(false);
  const [autoRefreshSec, setAutoRefreshSec] = useAutoRefreshPreference(refreshCfg.intervalMin);
  const refreshState = useDashboardRefresh({
    dataset,
    isShared,
    isAdmin,
    // no Modo TV o próprio contador da TV comanda as atualizações
    intervalSec: tvMode ? 0 : autoRefreshSec,
  });
  const { refresh, refreshing } = refreshState;

  React.useEffect(() => localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0"), [collapsed]);

  const allTickets = dataset.tickets;
  const months = React.useMemo(() => availableMonths(allTickets), [allTickets]);
  // seletor: meses dos chamados + calendário (fontes JSON/SQL funcionam sem chamados carregados)
  const periodMonths = React.useMemo(() => pickerMonths(months), [months]);
  // chamados críticos para cobrar (selo no menu)
  const chargeCfg = useChargeConfig();
  const nowMinute = useNow();
  const criticalCharges = React.useMemo(
    () =>
      chargeCandidates(allTickets, chargeCfg, nowMinute).filter(
        (c) => c.assessment.level === "critical",
      ).length,
    [allTickets, chargeCfg, nowMinute],
  );

  // Período inicial: últimos 3 meses disponíveis (uma vez por origem de dados)
  const initialized = React.useRef<string | null>(null);
  React.useEffect(() => {
    // só na primeira carga de cada origem: atualizações/sincronizações não mexem nos filtros
    const key = dataset.source;
    if (initialized.current === key || !months.length) return;
    initialized.current = key;
    setFilters((f) => (f.months.length || f.range ? f : { ...f, months: months.slice(-3) }));
  }, [months, dataset]);

  const tickets = React.useMemo(() => {
    const base = filterTickets(allTickets, filters);
    if (!crossFilters.length) return base;
    return base.filter((t) => crossFilters.every((f) => groupKey(t, f.field) === f.value));
  }, [allTickets, filters, crossFilters]);

  const options = React.useMemo(
    () => ({
      teams: uniqueSorted(allTickets.map((t) => t.team)),
      categories: uniqueSorted(allTickets.map((t) => t.category)),
      clients: uniqueSorted(allTickets.map((t) => t.client)),
      technicians: uniqueSorted(allTickets.map((t) => t.technician)),
    }),
    [allTickets],
  );
  const visibleTabs = TABS.filter((t) => !t.admin || isAdmin);
  React.useEffect(() => {
    if (!visibleTabs.some((t) => t.id === tab)) setTab("panels");
  }, [visibleTabs, tab]);

  // ---------------- Atalhos de teclado ----------------
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------------- Modo TV ----------------
  const [countdown, setCountdown] = React.useState(TV_REFRESH_SECONDS);
  const exitTv = React.useCallback(() => {
    setTvMode(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);
  React.useEffect(() => {
    if (!tvMode) return;
    setCountdown(TV_REFRESH_SECONDS);
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          void refresh(true);
          return TV_REFRESH_SECONDS;
        }
        return c - 1;
      });
    }, 1000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && exitTv();
    const onFs = () => !document.fullscreenElement && setTvMode(false);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      clearInterval(t);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [tvMode, refresh, exitTv]);

  const enterTv = async () => {
    setTab("panels");
    setTvMode(true);
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      /* o navegador pode recusar tela cheia */
    }
  };

  // ---------------- Exportações ----------------
  const periodLabel = describePeriod(filters);
  const exportExcel = async () => {
    setExporting(true);
    const id = toast.loading("Gerando planilha executiva…");
    try {
      const buf = await buildExecutiveWorkbook({
        tickets,
        referenceDate: dataset.referenceDate,
        periodLabel,
      });
      downloadBlob(
        new Blob([buf], { type: XLSX_MIME }),
        `pontestur-glpi-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      await recordActivity("export_excel", periodLabel, { rows: tickets.length });
      toast.success("Planilha gerada.", { id });
    } catch (e: any) {
      toast.error(`Falha ao gerar Excel: ${e?.message ?? e}`, { id });
    } finally {
      setExporting(false);
    }
  };
  const exportPdf = () => {
    void recordActivity("export_pdf", periodLabel);
    setTimeout(() => window.print(), 50);
  };
  const csvDisabled = ["panels", "query", "compare", "settings"].includes(tab);
  const exportCsvGeneral = () => {
    downloadCsv("chamados.csv", EXPORT_HEADER, exportRows(tickets, dataset.referenceDate));
    void recordActivity("export_csv", tab, { rows: tickets.length });
  };
  const logout = async () => {
    await signOut();
    await navigate({ to: "/auth" });
  };

  const commands: Command[] = [
    ...visibleTabs.map((t) => ({
      id: `tab-${t.id}`,
      label: `Ir para ${t.label}`,
      group: "Navegação",
      icon: t.icon,
      keywords: t.description,
      run: () => setTab(t.id),
    })),
    {
      id: "sync",
      label: "Atualizar agora",
      group: "Ações",
      icon: <RefreshCw />,
      run: () => void refresh(),
    },
    {
      id: "excel",
      label: "Exportar Excel executivo",
      group: "Ações",
      icon: <FileSpreadsheet />,
      run: () => void exportExcel(),
    },
    {
      id: "pdf",
      label: "Exportar PDF (impressão)",
      group: "Ações",
      icon: <Printer />,
      run: exportPdf,
    },
    { id: "tv", label: "Abrir Modo TV", group: "Ações", icon: <Tv />, run: () => void enterTv() },
    {
      id: "theme",
      label: theme === "dark" ? "Usar tema claro" : "Usar tema escuro",
      group: "Preferências",
      icon: theme === "dark" ? <Sun /> : <Moon />,
      run: toggle,
    },
    {
      id: "sidebar",
      label: collapsed ? "Expandir barra lateral" : "Recolher barra lateral",
      group: "Preferências",
      icon: <ChevronsLeft />,
      run: () => setCollapsed((c) => !c),
    },
    {
      id: "p-3",
      label: "Período: últimos 3 meses",
      group: "Período",
      icon: <Filter />,
      run: () => setFilters((f) => ({ ...f, months: periodMonths.slice(-3), range: null })),
    },
    {
      id: "p-6",
      label: "Período: últimos 6 meses",
      group: "Período",
      icon: <Filter />,
      run: () => setFilters((f) => ({ ...f, months: periodMonths.slice(-6), range: null })),
    },
    {
      id: "p-12",
      label: "Período: últimos 12 meses",
      group: "Período",
      icon: <Filter />,
      run: () => setFilters((f) => ({ ...f, months: periodMonths.slice(-12), range: null })),
    },
    {
      id: "p-all",
      label: "Período: todo o histórico",
      group: "Período",
      icon: <Filter />,
      run: () => setFilters((f) => ({ ...f, months: [], range: null })),
    },
    ...options.teams.map((t) => ({
      id: `team-${t}`,
      label: `Filtrar equipe: ${t}`,
      group: "Equipes",
      icon: <UsersRound />,
      run: () => setFilters((f) => ({ ...f, team: t })),
    })),
    {
      id: "logout",
      label: "Sair da conta",
      group: "Conta",
      icon: <LogOut />,
      run: () => void logout(),
    },
  ];

  if (!user) return null;
  const ctx: DashboardContextValue = {
    user,
    isAdmin,
    dataset,
    isSharedDataset: isShared,
    tickets,
    allTickets,
    filters,
    periodLabel,
    referenceDate: dataset.referenceDate,
    glpiBaseUrl: refreshCfg.glpiBaseUrl,
    tvMode,
    options,
    params: paramsFromFilters(filters, months),
    crossFilters,
    addCrossFilter: (f) => {
      setCrossFilters((cur) => [...cur.filter((x) => x.field !== f.field), f]);
      toast.success(`Painel filtrado por ${GROUP_BY_LABELS[f.field].toLowerCase()}: ${f.label}`);
    },
    removeCrossFilter: (i) => setCrossFilters((cur) => cur.filter((_, k) => k !== i)),
    clearCrossFilters: () => setCrossFilters([]),
  };
  const current = TABS.find((t) => t.id === tab)!;
  const hasFilters = filters.team !== ALL || filters.client !== ALL || crossFilters.length > 0;

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 bg-sidebar p-3 text-sidebar-foreground">
      <div
        className={cn(
          "mb-4 flex items-center gap-2.5 px-1 pt-1",
          collapsed && "justify-center px-0",
        )}
      >
        <img
          src="/favicon.svg"
          alt=""
          className="h-9 w-9 shrink-0 rounded-xl shadow-lg shadow-black/30"
        />
        {!collapsed && (
          <div className="leading-tight">
            <div className="font-display text-lg font-bold tracking-tight text-white">
              PontesTur
            </div>
            <div className="text-[11px] text-sidebar-muted">Painel Executivo GLPI</div>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest text-sidebar-muted">
          Análise
        </div>
      )}
      {visibleTabs.map((t, i) => (
        <React.Fragment key={t.id}>
          {t.id === "settings" && !collapsed && (
            <div className="px-2.5 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-widest text-sidebar-muted">
              Administração
            </div>
          )}
          {t.id === "settings" && collapsed && <div className="mx-3 my-2 h-px bg-white/10" />}
          <button
            onClick={() => {
              setTab(t.id);
              setMobileNav(false);
            }}
            title={collapsed ? t.label : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all [&_svg]:h-[18px] [&_svg]:w-[18px]",
              collapsed && "justify-center px-0",
              tab === t.id
                ? "bg-[var(--sidebar-active)] text-white"
                : "text-sidebar-foreground/75 hover:bg-white/5 hover:text-white",
            )}
            style={{ animationDelay: `${i * 30}ms` }}
          >
            {tab === t.id && (
              <span className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-[var(--chart-2)]" />
            )}
            <span
              className={cn(
                "transition-transform group-hover:scale-110",
                tab === t.id && "text-[var(--chart-2)]",
              )}
            >
              {t.icon}
            </span>
            {!collapsed && t.label}
            {t.id === "charges" && criticalCharges > 0 && (
              <span
                className={cn(
                  "num rounded-full bg-danger px-1.5 text-[10px] font-semibold leading-4 text-white",
                  collapsed ? "absolute right-1.5 top-1" : "ml-auto",
                )}
                title={`${criticalCharges} chamado(s) crítico(s) para cobrar`}
              >
                {criticalCharges}
              </span>
            )}
          </button>
        </React.Fragment>
      ))}
      <div className="mt-auto space-y-2">
        {!collapsed && (
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-white">
              <Database className="h-3.5 w-3.5 text-[var(--chart-2)]" />{" "}
              {SOURCE_LABEL[dataset.source]}
            </div>
            <div className="mt-1 text-sidebar-muted">
              {fmtNumber(allTickets.length)} chamados
              {dataset.syncedAt && <> · sync {fmtDateTime(dataset.syncedAt)}</>}
            </div>
          </div>
        )}
        <div className={cn("flex items-center gap-2.5 rounded-xl p-2", !collapsed && "bg-white/5")}>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[var(--chart-2)] to-[var(--brand)] text-xs font-bold text-white ring-2 ring-white/10">
            {initials(user.label)}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium text-white">{user.label}</div>
              <div className="text-[11px] text-sidebar-muted">
                {isAdmin ? "Administrador" : "Visualizador"}
              </div>
            </div>
          )}
          {!collapsed && (
            <button
              onClick={logout}
              title="Sair"
              aria-label="Sair"
              className="rounded-lg p-1.5 text-sidebar-muted transition hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden w-full items-center justify-center gap-2 rounded-lg py-1.5 text-xs text-sidebar-muted transition hover:bg-white/5 hover:text-white lg:flex"
          title={collapsed ? "Expandir" : "Recolher"}
        >
          {collapsed ? (
            <ChevronsRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronsLeft className="h-4 w-4" /> Recolher
            </>
          )}
        </button>
      </div>
    </nav>
  );

  return (
    <DashboardProvider value={ctx}>
      <ChargeProvider>
        <TicketDetailsProvider>
          <ChartActionsProvider>
            <div className={cn("flex min-h-screen", tvMode && "tv-mode")}>
              {!tvMode && (
                <aside
                  className={cn(
                    "no-print sticky top-0 hidden h-screen shrink-0 transition-[width] duration-300 lg:block",
                    collapsed ? "w-[76px]" : "w-64",
                  )}
                >
                  {sidebar}
                </aside>
              )}
              {mobileNav && !tvMode && (
                <div className="fixed inset-0 z-50 lg:hidden">
                  <div
                    className="absolute inset-0 bg-black/50 animate-fade-in"
                    onClick={() => setMobileNav(false)}
                  />
                  <div className="absolute inset-y-0 left-0 w-64 animate-[slide-up_0.25s_ease-out]">
                    {sidebar}
                  </div>
                </div>
              )}

              <div className="min-w-0 flex-1">
                {/* Cabeçalho de impressão */}
                <div className="print-only mb-4 border-b pb-3">
                  <BrandMark subtitle="Relatório Executivo de Suporte — GLPI" />
                  <div className="mt-2 text-sm">
                    Período: <b>{periodLabel}</b> · Emitido em{" "}
                    {fmtDateTime(new Date().toISOString())} · Origem: {SOURCE_LABEL[dataset.source]}
                  </div>
                </div>

                {tvMode ? (
                  <div className="flex items-center justify-between border-b bg-card/80 px-8 py-4 backdrop-blur">
                    <BrandMark subtitle={`Modo TV · ${periodLabel}`} />
                    <div className="flex items-center gap-5 text-sm text-muted-foreground">
                      <div className="flex items-center gap-3">
                        <div className="relative h-10 w-10">
                          <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
                            <circle
                              cx="18"
                              cy="18"
                              r="15.5"
                              fill="none"
                              stroke="var(--border)"
                              strokeWidth="3"
                            />
                            <circle
                              cx="18"
                              cy="18"
                              r="15.5"
                              fill="none"
                              stroke="var(--brand)"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeDasharray={`${(countdown / TV_REFRESH_SECONDS) * 97.4} 97.4`}
                              className="transition-all duration-1000"
                            />
                          </svg>
                          {refreshing && <Spinner className="absolute inset-0 m-auto" />}
                        </div>
                        <span className="num">
                          Atualiza em {Math.floor(countdown / 60)}:
                          {String(countdown % 60).padStart(2, "0")}
                        </span>
                      </div>
                      <Button variant="outline" size="sm" onClick={exitTv}>
                        <X /> Sair (Esc)
                      </Button>
                    </div>
                  </div>
                ) : (
                  <header className="no-print sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl">
                    <div className="flex flex-wrap items-center gap-3 px-4 py-3 lg:px-6">
                      <button
                        className="rounded-lg p-2 hover:bg-muted lg:hidden"
                        onClick={() => setMobileNav(true)}
                        aria-label="Abrir menu"
                      >
                        <Menu className="h-5 w-5" />
                      </button>
                      <div className="min-w-0">
                        <h1 className="truncate text-xl font-semibold">{current.label}</h1>
                        <p className="hidden truncate text-xs text-muted-foreground sm:block">
                          {current.description}
                        </p>
                      </div>
                      <div className="ml-auto flex items-center gap-2">
                        <button
                          onClick={() => setPaletteOpen(true)}
                          className="hidden h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground shadow-xs transition hover:border-input hover:text-foreground md:flex"
                        >
                          <Search className="h-4 w-4" /> Buscar ações…
                          <kbd className="ml-4 flex items-center gap-0.5 rounded border bg-muted px-1.5 text-[10px]">
                            <CommandIcon className="h-2.5 w-2.5" />K
                          </kbd>
                        </button>
                        <AutoRefreshControl
                          state={refreshState}
                          intervalSec={autoRefreshSec}
                          onIntervalChange={setAutoRefreshSec}
                        />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="outline" disabled={exporting}>
                              {exporting ? <Spinner /> : <Download />}{" "}
                              <span className="hidden xl:inline">Exportar</span>{" "}
                              <ChevronDown className="opacity-60" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Exportar · {periodLabel}</DropdownMenuLabel>
                            <DropdownMenuItem onSelect={() => void exportExcel()}>
                              <FileSpreadsheet /> Excel executivo (.xlsx)
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={exportPdf}>
                              <Printer /> PDF (impressão do navegador)
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem disabled={csvDisabled} onSelect={exportCsvGeneral}>
                              <FileDown /> CSV{" "}
                              {csvDisabled && (
                                <span className="ml-auto text-[10px]">use a aba</span>
                              )}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button size="sm" onClick={enterTv} title="Modo TV">
                          <Tv /> <span className="hidden xl:inline">Modo TV</span>
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={toggle}
                          title="Alternar tema"
                          aria-label="Alternar tema"
                        >
                          <span key={theme} className="animate-scale-in">
                            {theme === "dark" ? <Sun /> : <Moon />}
                          </span>
                        </Button>
                      </div>
                    </div>
                    {(tab === "panels" || tab === "query") && (
                      <div className="flex flex-wrap items-center gap-2 px-4 pb-3 lg:px-6">
                        <PeriodPicker
                          months={periodMonths}
                          value={filters}
                          onChange={(p) => setFilters((f) => ({ ...f, ...p }))}
                        />
                        <OptionPicker
                          icon={<UsersRound />}
                          placeholder="Todas as equipes"
                          searchPlaceholder="Buscar equipe…"
                          options={options.teams}
                          value={filters.team}
                          onChange={(team) => setFilters((f) => ({ ...f, team }))}
                        />
                        <OptionPicker
                          icon={<Building2 />}
                          placeholder="Todos os clientes"
                          searchPlaceholder="Buscar cliente…"
                          options={options.clients}
                          value={filters.client}
                          onChange={(client) => setFilters((f) => ({ ...f, client }))}
                        />
                        {crossFilters.map((f, i) => (
                          <span
                            key={`${f.field}-${f.value}`}
                            className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand-soft py-1 pl-3 pr-1.5 text-xs font-medium text-brand animate-scale-in"
                          >
                            <Filter className="h-3 w-3" />
                            {GROUP_BY_LABELS[f.field]}: {f.label}
                            <button
                              onClick={() => ctx.removeCrossFilter(i)}
                              className="rounded-full p-0.5 hover:bg-brand/15"
                              aria-label={`Remover filtro ${f.label}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        {hasFilters && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setFilters((f) => ({ ...f, team: ALL, client: ALL }));
                              setCrossFilters([]);
                            }}
                          >
                            Limpar filtros
                          </Button>
                        )}
                        <span className="ml-auto text-xs text-muted-foreground">
                          <b className="num text-foreground">{fmtNumber(tickets.length)}</b>{" "}
                          chamados no recorte
                        </span>
                      </div>
                    )}
                  </header>
                )}

                <main
                  key={tab}
                  className={cn("print-main space-y-6 p-4 animate-fade-in lg:p-6", tvMode && "p-8")}
                >
                  {isLoading ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {Array.from({ length: 8 }).map((_, i) => (
                          <Skeleton key={i} className="h-32" />
                        ))}
                      </div>
                      <Skeleton className="h-80" />
                    </div>
                  ) : (
                    <>
                      {!isShared && !tvMode && (
                        <Notice
                          variant="warning"
                          title="Nenhum chamado carregado"
                          className="no-print"
                          action={
                            isAdmin && tab !== "settings" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setTab("settings")}
                              >
                                Carregar dados
                              </Button>
                            ) : undefined
                          }
                        >
                          Os indicadores ficam vazios até os chamados serem carregados.{" "}
                          {isAdmin
                            ? "Conecte o banco do GLPI em Configurações (ou use a API ou um CSV)."
                            : "Aguarde um administrador carregar os dados."}
                        </Notice>
                      )}
                      {(tab === "panels" || tvMode) && <ExecutiveSummary />}
                      {tab === "panels" && <PanelsTab />}
                      {tab === "query" && !tvMode && <QueryTab />}
                      {tab === "charges" && !tvMode && <ChargesTab />}
                      {tab === "compare" && !tvMode && <CompareTab />}
                      {tab === "settings" && isAdmin && !tvMode && <SettingsTab />}
                      {tab === "users" && isAdmin && !tvMode && <UsersTab />}
                      {tab === "activity" && isAdmin && !tvMode && <ActivityTab />}
                    </>
                  )}
                </main>
              </div>
            </div>
            <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
          </ChartActionsProvider>
        </TicketDetailsProvider>
      </ChargeProvider>
    </DashboardProvider>
  );
}

/** Seletor com busca (equipe/cliente). */
function OptionPicker({
  icon,
  placeholder,
  searchPlaceholder,
  options,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  placeholder: string;
  searchPlaceholder: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const shown = options.filter((o) => !q || o.toLowerCase().includes(q.toLowerCase()));
  const active = value !== ALL;
  return (
    <Popover.Root open={open} onOpenChange={(o) => (setOpen(o), o && setQ(""))}>
      <Popover.Trigger asChild>
        <button
          className={cn(
            "inline-flex h-9 max-w-56 items-center gap-2 rounded-lg border px-3 text-sm shadow-xs transition [&_svg]:h-4 [&_svg]:w-4",
            active ? "border-brand/50 bg-brand-soft text-brand" : "bg-card hover:border-input",
          )}
        >
          {icon}
          <span className="truncate">{active ? value : placeholder}</span>
          <ChevronDown className="ml-auto opacity-50" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-64 rounded-xl border bg-card p-1.5 shadow-xl animate-scale-in"
        >
          <div className="relative mb-1">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-lg border bg-transparent pl-8 pr-2 text-sm outline-none focus:border-brand"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {[ALL, ...shown].map((o) => (
              <button
                key={o}
                onClick={() => {
                  onChange(o);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-brand-soft hover:text-brand",
                  value === o && "font-medium text-brand",
                )}
              >
                <Check className={cn("h-3.5 w-3.5", value === o ? "opacity-100" : "opacity-0")} />
                <span className="truncate">{o === ALL ? placeholder : o}</span>
              </button>
            ))}
            {!shown.length && (
              <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                Nada encontrado.
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
