import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  DatabaseSearch,
  ChevronsLeft,
  FileSpreadsheet,
  Filter,
  GitCompare,
  House,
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
  UserRound,
  UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/dashboard/Brand";
import { ChartActionsProvider } from "@/components/dashboard/ChartActions";
import { CommandPalette, type Command } from "@/components/dashboard/CommandPalette";
import { ExecutiveSummary } from "@/components/dashboard/ExecutiveSummary";
import {
  decodeFilters,
  encodeFilters,
  followCalendar,
  loadFilters,
  saveFilters,
} from "@/lib/filter-storage";
import type { SavedView, ViewTab } from "@/lib/views";
import { SavedViews } from "@/components/dashboard/layout/SavedViews";
import { normName } from "@/components/dashboard/technician/TechnicianLink";
import type { FilterValues } from "@/lib/glpi/json-source";
import {
  DashboardProvider,
  uniqueSorted,
  type CrossFilter,
  type SettingsSection,
  type TabId,
  type DashboardContextValue,
} from "@/components/dashboard/shared";
import { TicketDetailsProvider } from "@/components/dashboard/TicketDetails";
import { AutoRefreshControl } from "@/components/dashboard/AutoRefreshControl";
import { ChargeProvider } from "@/components/dashboard/charges/ChargeDialog";
import { PriorityWatcher } from "@/components/dashboard/priority/PriorityWatcher";
import { usePriorityRule } from "@/hooks/use-priority-clients";
import { useChargeCandidates } from "@/components/dashboard/charges/use-charge-candidates";
import { AppSidebar } from "@/components/dashboard/layout/AppSidebar";
import { FilterBar } from "@/components/dashboard/layout/FilterBar";
import { HeaderMenu } from "@/components/dashboard/layout/HeaderMenu";
import { lazyTab, whenIdle } from "@/components/dashboard/layout/lazy-tab";
import { DataAgeBanner } from "@/components/dashboard/layout/DataAgeBanner";
import { TvHeader } from "@/components/dashboard/layout/TvHeader";
import { toRefreshError } from "@/lib/glpi/freshness";
import { Button } from "@/components/ui/button";
import { Skeleton, Spinner } from "@/components/ui/misc";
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
  inScope,
  fmtDateTime,
  monthKey,
  parseDay,
} from "@/lib/glpi/metrics";
import { priorityRank } from "@/lib/glpi/ticket-fields";
import { EXPORT_HEADER, exportRows } from "@/lib/glpi/operations";
import { UNASSIGNED } from "@/lib/glpi/glpi-mapping";
import { ALL, EMPTY_FILTERS, type DashboardFilters } from "@/lib/glpi/types";
import { GROUP_BY_LABELS, groupKey } from "@/lib/glpi/widgets";
import { paramsFromFilters } from "@/lib/glpi/sql-params";
import { recordActivity } from "@/lib/workspace";
import { cn, plural } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  ssr: false,
  // ?tv=1 abre direto no Modo TV; qualquer outro valor é ignorado
  validateSearch: (search: Record<string, unknown>): { tv?: 1 } =>
    search.tv === 1 || search.tv === "1" || search.tv === true ? { tv: 1 } : {},
  component: DashboardPage,
});

// cada tela vem em um arquivo próprio: a primeira abre sem esperar pelas outras
const OverviewTab = lazyTab(() =>
  import("@/components/dashboard/overview/OverviewTab").then((m) => m.OverviewTab),
);
const PanelsTab = lazyTab(() =>
  import("@/components/dashboard/PanelsTab").then((m) => m.PanelsTab),
);
const QueryTab = lazyTab(() => import("@/components/dashboard/QueryTab").then((m) => m.QueryTab));
const QueriesTab = lazyTab(() =>
  import("@/components/dashboard/queries/QueriesTab").then((m) => m.QueriesTab),
);
const ChargesTab = lazyTab(() =>
  import("@/components/dashboard/charges/ChargesTab").then((m) => m.ChargesTab),
);
const CompareTab = lazyTab(() =>
  import("@/components/dashboard/CompareTab").then((m) => m.CompareTab),
);
const TechnicianPage = lazyTab(() =>
  import("@/components/dashboard/technician/TechnicianPage").then((m) => m.TechnicianPage),
);
const SettingsTab = lazyTab(() =>
  import("@/components/dashboard/SettingsTab").then((m) => m.SettingsTab),
);
const UsersTab = lazyTab(() => import("@/components/dashboard/UsersTab").then((m) => m.UsersTab));
const ActivityTab = lazyTab(() =>
  import("@/components/dashboard/UsersTab").then((m) => m.ActivityTab),
);
const VIEWER_SCREENS = [OverviewTab, PanelsTab, QueryTab, ChargesTab, CompareTab, TechnicianPage];
const ADMIN_SCREENS = [QueriesTab, SettingsTab, UsersTab];

const TABS: {
  id: TabId;
  label: string;
  description: string;
  icon: React.ReactNode;
  admin?: boolean;
  /** Fora do menu (aberta a partir de outras telas). */
  hidden?: boolean;
}[] = [
  {
    id: "overview",
    label: "Visão geral",
    description: "Situação atual, o que precisa de ação e carga por técnico",
    icon: <House />,
  },
  {
    id: "panels",
    label: "Meus Painéis",
    description: "Painéis personalizados",
    icon: <LayoutDashboard />,
  },
  { id: "query", label: "Pesquisa", description: "Busca e filtros de chamados", icon: <Search /> },
  {
    id: "queries",
    label: "Consultas",
    description: "Métricas próprias em SQL sobre os chamados carregados",
    icon: <DatabaseSearch />,
    admin: true,
  },
  {
    id: "charges",
    label: "Cobranças",
    description: "Chamados parados, sem resposta ou com SLA em risco",
    icon: <Megaphone />,
  },
  { id: "compare", label: "Comparar", description: "Períodos A × B", icon: <GitCompare /> },
  {
    id: "technician",
    label: "Técnico",
    description: "Indicadores, chamados e cobranças de um técnico",
    icon: <UserRound />,
    hidden: true,
  },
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
  json: "PowerDash",
} as const;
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
  return <Dashboard userId={user.id} />;
}

function LoadingScreen() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-80" />
    </div>
  );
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

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Abas de análise: todas usam a mesma barra de filtros. */
const FILTER_TABS: TabId[] = [
  "overview",
  "panels",
  "query",
  "queries",
  "charges",
  "compare",
  "technician",
];
/** Tratam do momento atual ou escolhem os próprios períodos. */
const NO_PERIOD_TABS: TabId[] = ["charges", "compare"];
const TAB_KEY = "pontestur.tab";
const TV_KEY = "pontestur.tv";

/** Estado que sobrevive ao recarregar a página, só nesta aba do navegador. */
function useSessionState<T extends string>(key: string, initial: T | null) {
  const [value, setValue] = React.useState<T | null>(
    () => (sessionStorage.getItem(key) as T | null) ?? initial,
  );
  const set = React.useCallback(
    (v: T | null) => {
      if (v == null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, v);
      setValue(v);
    },
    [key],
  );
  return [value, set] as const;
}

const EMPTY_VALUES: FilterValues = { teams: [], people: [], categories: [], clients: [] };

/** Junta valores de filtro novos; devolve o mesmo objeto quando nada mudou. */
function mergeValues(cur: FilterValues, add: FilterValues): FilterValues {
  const union = (a: string[], b: string[]) => Array.from(new Set([...a, ...b]));
  const key = (p: FilterValues["people"][number]) => `${p.technician}|${p.team ?? ""}`;
  const known = new Set(cur.people.map(key));
  const next = {
    teams: union(cur.teams, add.teams),
    people: [...cur.people, ...add.people.filter((p) => !known.has(key(p)))],
    categories: union(cur.categories, add.categories),
    clients: union(cur.clients, add.clients),
  };
  const size = (v: FilterValues) =>
    v.teams.length + v.people.length + v.categories.length + v.clients.length;
  return size(next) === size(cur) ? cur : next;
}

function Dashboard({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const { user, isAdmin } = useAccess();
  const { theme, toggle } = useTheme();
  const { dataset, isShared, isLoading, loadError } = useDataset();
  const refreshDoc = useWorkspaceDoc<RefreshConfig>("refresh_config");
  const refreshCfg = { ...DEFAULT_REFRESH, ...(refreshDoc.data?.data ?? {}) };
  // Modo TV: vem do endereço (?tv=1) ou desta aba do navegador, e resiste a recarregar a página
  const { tv: tvParam } = Route.useSearch();
  const [tv, setTv] = useSessionState<"1">(TV_KEY, tvParam ? "1" : null);
  const tvMode = tv === "1";
  const [savedTab] = React.useState<TabId | null>(() => {
    // a TV mostra sempre os painéis
    if (tvMode) return "panels";
    const t = sessionStorage.getItem(TAB_KEY) as TabId | null;
    return t && TABS.some((x) => x.id === t) ? t : null;
  });
  const [tab, setTabState] = React.useState<TabId>(savedTab ?? "overview");
  const tabChosen = React.useRef(!!savedTab);
  const setTab = React.useCallback((t: TabId) => {
    tabChosen.current = true;
    sessionStorage.setItem(TAB_KEY, t);
    setTabState(t);
  }, []);
  // busca trazida do "Buscar…" do topo; vale só enquanto a Pesquisa está aberta
  const [ticketSearch, setTicketSearch] = React.useState({ text: "", n: 0 });
  React.useEffect(() => {
    if (tab !== "query") setTicketSearch((s) => (s.text ? { ...s, text: "" } : s));
  }, [tab]);
  const searchTickets = React.useCallback(
    (text: string) => {
      setTicketSearch((s) => ({ text, n: s.n + 1 }));
      setTab("query");
    },
    [setTab],
  );
  const [panelId, setPanelId] = useSessionState<string>("pontestur.painel", null);
  const [technician, setTechnician] = useSessionState<string>("pontestur.tecnico", null);
  const [settingsSection, setSettingsSection] = useSessionState<SettingsSection>(
    "pontestur.config",
    "dados",
  );
  const goTo = React.useCallback(
    (t: TabId, opts?: { settings?: SettingsSection }) => {
      if (opts?.settings) setSettingsSection(opts.settings);
      setTab(t);
    },
    [setTab, setSettingsSection],
  );
  const openTechnician = React.useCallback(
    (name: string) => {
      setTechnician(name);
      setTab("technician");
      window.scrollTo(0, 0);
    },
    [setTab, setTechnician],
  );
  // sem chamados carregados, a tela inicial são os painéis (que funcionam só com JSON)
  React.useEffect(() => {
    if (!isLoading && !isShared && !tabChosen.current) setTabState("panels");
    if (!isLoading) tabChosen.current = true;
  }, [isLoading, isShared]);

  // filtros guardados neste navegador, por usuário
  const [savedFilters] = React.useState(() => loadFilters(userId, pickerMonths([])));
  const [filters, setFilters] = React.useState<DashboardFilters>(savedFilters ?? EMPTY_FILTERS);
  const filtersTouched = React.useRef(false);
  const [jsonValues, setJsonValues] = React.useState<FilterValues>(EMPTY_VALUES);
  const registerFilterValues = React.useCallback(
    (v: FilterValues) => setJsonValues((cur) => mergeValues(cur, v)),
    [],
  );
  const [crossFilters, setCrossFilters] = React.useState<CrossFilter[]>([]);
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
    loaded: !isLoading,
    // no Modo TV o próprio contador da TV comanda as atualizações
    intervalSec: tvMode ? 0 : autoRefreshSec,
  });
  const { refresh, refreshing } = refreshState;
  const dataError = refreshState.lastError ?? (loadError ? toRefreshError(loadError) : null);

  // com a primeira tela pronta, busca o código das demais: trocar de tela é imediato
  React.useEffect(() => {
    if (isLoading) return;
    return whenIdle(() => {
      for (const s of isAdmin ? [...VIEWER_SCREENS, ...ADMIN_SCREENS] : VIEWER_SCREENS) s.preload();
    });
  }, [isLoading, isAdmin]);

  // cada tela abre do início, não na altura em que a anterior estava
  React.useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);
  React.useEffect(() => localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : "0"), [collapsed]);

  const allTickets = dataset.tickets;
  const months = React.useMemo(() => availableMonths(allTickets), [allTickets]);
  // seletor: meses dos chamados + calendário (fontes JSON/SQL funcionam sem chamados carregados)
  // (a tela é redesenhada ao menos a cada minuto, então a virada do mês é percebida sozinha)
  const currentMonth = monthKey(new Date());
  const periodMonths = React.useMemo(
    () => pickerMonths(months, 24, parseDay(`${currentMonth}-01`)),
    [months, currentMonth],
  );
  // virou o mês com a tela aberta: "últimos N meses" acompanha. Ajustado durante o desenho,
  // antes de o efeito que guarda os filtros gravar os meses antigos como avulsos
  const [calendar, setCalendar] = React.useState(periodMonths);
  if (calendar.join() !== periodMonths.join()) {
    setCalendar(periodMonths);
    setFilters((f) => followCalendar(f, calendar, periodMonths));
  }
  // chamados críticos para cobrar (selo no menu)
  const priority = usePriorityRule(allTickets);
  const criticalCharges = useChargeCandidates(allTickets, priority).filter(
    (c) => c.assessment.level === "critical",
  ).length;

  // Período inicial: últimos 3 meses disponíveis (uma vez por origem de dados)
  const initialized = React.useRef<string | null>(null);
  React.useEffect(() => {
    // só na primeira carga de cada origem: atualizações/sincronizações não mexem nos filtros
    const key = dataset.source;
    if (initialized.current === key || !months.length) return;
    initialized.current = key;
    if (savedFilters || filtersTouched.current) return;
    setFilters((f) => (f.months.length || f.range ? f : { ...f, months: months.slice(-3) }));
  }, [months, dataset, savedFilters]);

  // o período inicial (que ninguém escolheu) acompanha os meses com chamados
  const previousMonths = React.useRef(months);
  React.useEffect(() => {
    const previous = previousMonths.current;
    previousMonths.current = months;
    if (savedFilters || filtersTouched.current) return;
    setFilters((f) => followCalendar(f, previous, months));
  }, [months, savedFilters]);

  React.useEffect(() => {
    if (filtersTouched.current) saveFilters(userId, filters, periodMonths);
  }, [userId, filters, periodMonths]);

  /** Técnicos por equipe, dos chamados e das fontes JSON. */
  const people = React.useMemo(() => {
    const m = new Map<string, Set<string>>();
    const add = (technician: string, team: string | null) =>
      m.set(technician, (m.get(technician) ?? new Set()).add(team ?? ""));
    for (const t of allTickets) add(t.technician, t.team);
    for (const p of jsonValues.people) add(p.technician, p.team);
    return m;
  }, [allTickets, jsonValues]);

  const changeFilters = React.useCallback(
    (patch: Partial<DashboardFilters>) => {
      filtersTouched.current = true;
      setFilters((f) => {
        const next = { ...f, ...patch };
        // ao trocar de equipe, não mantém um técnico de outra equipe
        if (patch.team && patch.team !== ALL && next.technician !== ALL) {
          const teams = people.get(next.technician);
          if (teams && !teams.has(patch.team) && !teams.has("") && !patch.technician)
            next.technician = ALL;
        }
        return next;
      });
    },
    [people],
  );

  const tickets = React.useMemo(() => {
    const base = filterTickets(allTickets, filters);
    if (!crossFilters.length) return base;
    return base.filter((t) => crossFilters.every((f) => groupKey(t, f.field) === f.value));
  }, [allTickets, filters, crossFilters]);
  // mesmos filtros, sem período (situação atual, tendências e comparações)
  const scopedTickets = React.useMemo(
    () =>
      allTickets.filter(
        (t) =>
          inScope(t, filters) &&
          crossFilters.every((f) => f.field === "month" || groupKey(t, f.field) === f.value),
      ),
    [allTickets, filters, crossFilters],
  );

  const options = React.useMemo(
    () => ({
      teams: uniqueSorted([...allTickets.map((t) => t.team), ...jsonValues.teams]),
      categories: uniqueSorted([...allTickets.map((t) => t.category), ...jsonValues.categories]),
      clients: uniqueSorted([...allTickets.map((t) => t.client), ...jsonValues.clients]),
      technicians: uniqueSorted(Array.from(people.keys())),
      priorities: Array.from(new Set(allTickets.map((t) => t.priority)))
        .filter((p): p is string => !!p)
        .sort((a, b) => (priorityRank(b) ?? 0) - (priorityRank(a) ?? 0)),
      types: uniqueSorted(allTickets.map((t) => t.type)),
      locations: uniqueSorted(allTickets.map((t) => t.location)),
    }),
    [allTickets, jsonValues, people],
  );
  const filterOptions = React.useMemo(
    () =>
      filters.team === ALL
        ? options
        : {
            ...options,
            technicians: options.technicians.filter((t) => {
              const teams = people.get(t);
              return teams?.has(filters.team) || teams?.has("");
            }),
          },
    [options, people, filters.team],
  );
  /** Técnicos com chamados carregados (têm página própria). */
  const knownTechnicians = React.useMemo(
    () =>
      new Map(
        allTickets
          .filter((t) => t.technician !== UNASSIGNED)
          .map((t) => [normName(t.technician), t.technician]),
      ),
    [allTickets],
  );
  const allowedTabs = TABS.filter((t) => !t.admin || isAdmin);
  const visibleTabs = allowedTabs.filter((t) => !t.hidden);
  React.useEffect(() => {
    // antes de o perfil chegar, as abas de administrador ainda não estão liberadas
    if (user && !allowedTabs.some((t) => t.id === tab)) setTab("overview");
  }, [user, allowedTabs, tab, setTab]);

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
  const exitTv = React.useCallback(() => {
    setTv(null);
    if (tvParam) void navigate({ to: "/dashboard", search: {}, replace: true });
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [setTv, tvParam, navigate]);
  React.useEffect(() => {
    if (!tvMode) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && exitTv();
    // recarregar a página também sai da tela cheia, mas não é sair do Modo TV
    let leaving = false;
    const onHide = () => (leaving = true);
    const onFs = () => !document.fullscreenElement && !leaving && exitTv();
    window.addEventListener("pagehide", onHide);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [tvMode, exitTv]);

  const enterTv = async () => {
    setTab("panels");
    setTv("1");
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
  const csvDisabled = [
    "overview",
    "panels",
    "query",
    "queries",
    "compare",
    "technician",
    "settings",
  ].includes(tab);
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
      run: () => changeFilters({ months: periodMonths.slice(-3), range: null }),
    },
    {
      id: "p-6",
      label: "Período: últimos 6 meses",
      group: "Período",
      icon: <Filter />,
      run: () => changeFilters({ months: periodMonths.slice(-6), range: null }),
    },
    {
      id: "p-12",
      label: "Período: últimos 12 meses",
      group: "Período",
      icon: <Filter />,
      run: () => changeFilters({ months: periodMonths.slice(-12), range: null }),
    },
    {
      id: "p-all",
      label: "Período: todo o histórico",
      group: "Período",
      icon: <Filter />,
      run: () => changeFilters({ months: [], range: null }),
    },
    ...options.teams.map((t) => ({
      id: `team-${t}`,
      label: `Filtrar equipe: ${t}`,
      group: "Equipes",
      icon: <UsersRound />,
      run: () => changeFilters({ team: t }),
    })),
    ...Array.from(knownTechnicians.values(), (t) => ({
      id: `tech-${t}`,
      label: `Página de ${t}`,
      group: "Técnicos",
      icon: <UserRound />,
      run: () => openTechnician(t),
    })),
    {
      id: "logout",
      label: "Sair da conta",
      group: "Conta",
      icon: <LogOut />,
      run: () => void logout(),
    },
  ];

  const params = React.useMemo(() => paramsFromFilters(filters, months), [filters, months]);
  const addCrossFilter = React.useCallback(
    (f: CrossFilter) => {
      // campos que existem na barra de filtros são aplicados nela
      if (
        f.field === "team" ||
        f.field === "technician" ||
        f.field === "category" ||
        f.field === "client" ||
        f.field === "priority" ||
        f.field === "type" ||
        f.field === "location"
      )
        changeFilters({ [f.field]: f.value });
      else setCrossFilters((cur) => [...cur.filter((x) => x.field !== f.field), f]);
      toast.success(`Painel filtrado por ${GROUP_BY_LABELS[f.field].toLowerCase()}: ${f.label}`);
    },
    [changeFilters],
  );
  const removeCrossFilter = React.useCallback(
    (i: number) => setCrossFilters((cur) => cur.filter((_, k) => k !== i)),
    [],
  );
  const clearCrossFilters = React.useCallback(() => setCrossFilters([]), []);
  // o mesmo objeto enquanto nada muda: abrir a busca ou atualizar não redesenha os gráficos
  const ctx = React.useMemo<DashboardContextValue | null>(
    () =>
      user && {
        user,
        isAdmin,
        dataset,
        isSharedDataset: isShared,
        tickets,
        scopedTickets,
        allTickets,
        priority,
        filters,
        periodLabel,
        referenceDate: dataset.referenceDate,
        glpiBaseUrl: refreshCfg.glpiBaseUrl,
        tvMode,
        options,
        params,
        crossFilters,
        registerFilterValues,
        goTo,
        settingsSection: settingsSection ?? "dados",
        panelId,
        setPanelId,
        technician,
        openTechnician,
        knownTechnicians,
        addCrossFilter,
        removeCrossFilter,
        clearCrossFilters,
      },
    [
      user,
      isAdmin,
      dataset,
      isShared,
      tickets,
      scopedTickets,
      allTickets,
      priority,
      filters,
      periodLabel,
      refreshCfg.glpiBaseUrl,
      tvMode,
      options,
      params,
      crossFilters,
      registerFilterValues,
      goTo,
      settingsSection,
      panelId,
      setPanelId,
      technician,
      openTechnician,
      knownTechnicians,
      addCrossFilter,
      removeCrossFilter,
      clearCrossFilters,
    ],
  );
  if (!user || !ctx) return null;
  const applyView = (v: SavedView) => {
    const f = decodeFilters(v.filters, periodMonths);
    if (!f) return void toast.error("Esta visão não pôde ser aberta. Salve-a de novo.");
    changeFilters(f);
    setCrossFilters([]);
    if (v.tab === "panels") setPanelId(v.panelId);
    setTab(v.tab);
  };
  const current = TABS.find((t) => t.id === tab)!;

  const sidebar = (
    <AppSidebar
      items={visibleTabs.map((t) =>
        t.id === "charges"
          ? {
              ...t,
              badge: criticalCharges,
              badgeTitle: `${plural(criticalCharges, "chamado crítico", "chamados críticos")} para cobrar`,
            }
          : t,
      )}
      active={tab}
      onSelect={(id) => {
        setTab(id);
        setMobileNav(false);
      }}
      collapsed={collapsed && !mobileNav}
      onToggleCollapsed={() => setCollapsed((c) => !c)}
      dataset={dataset}
      refreshError={dataError}
      user={user}
      isAdmin={isAdmin}
      onLogout={() => void logout()}
    />
  );

  return (
    <DashboardProvider value={ctx}>
      <ChargeProvider>
        <TicketDetailsProvider>
          <PriorityWatcher />
          <ChartActionsProvider>
            <div className={cn("flex min-h-screen", tvMode && "tv-mode")}>
              {!tvMode && (
                <aside
                  className={cn(
                    "no-print sticky top-0 hidden h-screen shrink-0 transition-[width] duration-300 lg:block",
                    collapsed ? "w-16" : "w-60",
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
                  <TvHeader
                    periodLabel={periodLabel}
                    intervalSec={autoRefreshSec}
                    refreshing={refreshing}
                    refresh={refresh}
                    lastError={dataError}
                    dataset={dataset}
                    onExit={exitTv}
                  />
                ) : (
                  <header className="no-print sticky top-0 z-30 border-b bg-background/85 backdrop-blur-md">
                    <div className="flex h-14 items-center gap-3 px-4 lg:px-6">
                      <button
                        className="-ml-1 rounded-lg p-2 hover:bg-muted lg:hidden"
                        onClick={() => setMobileNav(true)}
                        aria-label="Abrir menu"
                      >
                        <Menu className="h-5 w-5" />
                      </button>
                      <h1
                        className="min-w-0 truncate text-base font-semibold"
                        title={current.description}
                      >
                        {current.label}
                      </h1>
                      <div className="ml-auto flex items-center gap-2">
                        <button
                          onClick={() => setPaletteOpen(true)}
                          aria-label="Buscar chamados, telas e ações"
                          className="flex h-8 items-center gap-2 rounded-lg border bg-card px-2.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground md:w-52"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span className="hidden md:inline">Buscar…</span>
                          <kbd className="ml-auto hidden rounded bg-muted px-1.5 py-0.5 font-sans text-[10px] md:inline">
                            {IS_MAC ? "⌘K" : "Ctrl K"}
                          </kbd>
                        </button>
                        <AutoRefreshControl
                          dataset={dataset}
                          state={{ ...refreshState, lastError: dataError }}
                          intervalSec={autoRefreshSec}
                          onIntervalChange={setAutoRefreshSec}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={enterTv}
                          title="Modo TV"
                          aria-label="Modo TV"
                          className="max-sm:hidden"
                        >
                          <Tv /> <span className="hidden xl:inline">Modo TV</span>
                        </Button>
                        <HeaderMenu
                          periodLabel={periodLabel}
                          exporting={exporting}
                          onExportExcel={() => void exportExcel()}
                          onExportPdf={exportPdf}
                          onExportCsv={exportCsvGeneral}
                          csvDisabled={csvDisabled}
                          theme={theme}
                          onToggleTheme={toggle}
                        />
                      </div>
                    </div>
                    <DataAgeBanner dataset={dataset} error={dataError} />
                    {FILTER_TABS.includes(tab) && (
                      <div className="px-4 pb-3 lg:px-6">
                        <FilterBar
                          months={periodMonths}
                          options={filterOptions}
                          hide={
                            tab === "technician"
                              ? ["team", "technician"]
                              : NO_PERIOD_TABS.includes(tab)
                                ? ["period"]
                                : []
                          }
                          filters={filters}
                          onChange={changeFilters}
                          crossFilters={crossFilters}
                          onRemoveCrossFilter={removeCrossFilter}
                          onClear={() => {
                            changeFilters({
                              team: ALL,
                              technician: ALL,
                              category: ALL,
                              client: ALL,
                              priority: ALL,
                              type: ALL,
                              location: ALL,
                            });
                            setCrossFilters([]);
                          }}
                          count={
                            isShared && tab !== "technician" && !NO_PERIOD_TABS.includes(tab)
                              ? tickets.length
                              : null
                          }
                        >
                          {tab !== "technician" && tab !== "queries" && (
                            <SavedViews
                              isAdmin={isAdmin}
                              current={{
                                tab: tab as ViewTab,
                                panelId: tab === "panels" ? panelId : null,
                                filters: encodeFilters(filters, periodMonths),
                              }}
                              onApply={applyView}
                            />
                          )}
                        </FilterBar>
                      </div>
                    )}
                  </header>
                )}

                <main
                  key={tab}
                  className={cn("print-main space-y-5 p-4 animate-fade-in lg:p-6", tvMode && "p-8")}
                >
                  {isLoading ? (
                    <LoadingScreen />
                  ) : (
                    <React.Suspense fallback={<LoadingScreen />}>
                      {loadError && !tvMode && (
                        <p className="no-print text-[13px] text-warning">
                          Não foi possível ler os chamados. Clique em Sincronizar para tentar de
                          novo.
                        </p>
                      )}
                      {!isShared && !loadError && !tvMode && tab !== "overview" && (
                        <p className="no-print flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">
                          Nenhum chamado carregado: indicadores e cobranças ficam vazios.
                          {isAdmin && tab !== "settings" ? (
                            <button
                              className="font-medium text-brand underline-offset-4 hover:underline"
                              onClick={() => goTo("settings", { settings: "dados" })}
                            >
                              Carregar dados
                            </button>
                          ) : (
                            !isAdmin && "Aguarde um administrador carregar os dados."
                          )}
                        </p>
                      )}
                      {tab === "overview" && !tvMode && <OverviewTab />}
                      {/* TV: indicadores acima do painel; sem chamados, os que têm fonte JSON */}
                      {tvMode ? (
                        <ExecutiveSummary />
                      ) : (
                        tab === "panels" && !isShared && <ExecutiveSummary variant="sources" />
                      )}
                      {tab === "panels" && <PanelsTab />}
                      {tab === "query" && !tvMode && (
                        <QueryTab key={ticketSearch.n} initialText={ticketSearch.text} />
                      )}
                      {tab === "queries" && isAdmin && !tvMode && <QueriesTab />}
                      {tab === "charges" && !tvMode && <ChargesTab />}
                      {tab === "compare" && !tvMode && <CompareTab />}
                      {tab === "technician" && !tvMode && <TechnicianPage />}
                      {tab === "settings" && isAdmin && !tvMode && <SettingsTab />}
                      {tab === "users" && isAdmin && !tvMode && <UsersTab />}
                      {tab === "activity" && isAdmin && !tvMode && <ActivityTab />}
                    </React.Suspense>
                  )}
                </main>
              </div>
            </div>
            <CommandPalette
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              commands={commands}
              onSearchTickets={searchTickets}
            />
          </ChartActionsProvider>
        </TicketDetailsProvider>
      </ChargeProvider>
    </DashboardProvider>
  );
}
