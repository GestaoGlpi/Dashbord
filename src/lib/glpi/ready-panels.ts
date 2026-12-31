import { newId, newQueryWidget, type Panel, type QueryWidget, type Widget } from "./widgets";

/**
 * Painéis prontos: as análises da lista da PontesTur, sobre a cópia local dos chamados.
 * As consultas ficam no código (id "pronto:…"), então melhoram junto com o painel; para
 * personalizar uma, abra em Consultas e salve uma cópia.
 */
export type ReadyNeed = "history" | "replies" | "reopenings";

export interface ReadyQuery {
  id: string;
  name: string;
  description: string;
  sql: string;
  /** Dados que a origem precisa trazer para a análise ficar completa. */
  needs?: ReadyNeed;
  view: Partial<
    Pick<
      QueryWidget,
      "chart" | "width" | "height" | "labelColumn" | "valueColumns" | "ticketColumns" | "kpiMode"
    >
  >;
}

type Metric = {
  name: string;
  /** Agregação calculada nos dois períodos; a função recebe a tabela de cada um. */
  expr: string | ((table: string) => string);
  as: "comparar" | "comparar_tempo" | "comparar_pct" | "tendencia";
  /** Total de um grupo maior (ex.: do cliente), repetido em cada linha dele. */
  totalBy?: string;
};
const count = (name = "chamados"): Metric => ({ name, expr: "COUNT(*)", as: "comparar" });
const time = (name: string, column: string): Metric => ({
  name,
  expr: `AVG(${column}) * 3600`,
  as: "comparar_tempo",
});
const pct = (name: string, part: string, whole = "COUNT(*)"): Metric => ({
  name,
  expr: `100.0 * SUM(${part}) / ${whole}`,
  as: "comparar_pct",
});

/** Período atual x anterior por grupo, incluindo quem só aparece em um dos dois. */
function compare(o: {
  /** "clientes": inclui os chamados sem técnico e tira a própria empresa. */
  from?: "chamados" | "clientes";
  by: string[];
  metrics: Metric[];
  where?: string;
  /** Colunas a mais do período atual: [expressão, nome]. */
  current?: [string, string][];
  order?: string;
  limit?: number;
}): string {
  const by = o.by.join(", ");
  const from = o.from ?? "chamados";
  const where = o.where ? `\n   WHERE ${o.where}` : "";
  const value = (alias: string, m: Metric, i: number) =>
    m.totalBy ? `SUM(${alias}.m${i + 1}) OVER (PARTITION BY g.${m.totalBy})` : `${alias}.m${i + 1}`;
  const cols = (table: string) =>
    o.metrics
      .map((m, i) => `         ${typeof m.expr === "string" ? m.expr : m.expr(table)} AS m${i + 1}`)
      .join(",\n");
  const extra = (o.current ?? []).map(([e], i) => `,\n         ${e} AS x${i + 1}`).join("");
  return `WITH atual AS (
  SELECT ${by},
${cols(`${from}_filtrados`)}${extra}
    FROM ${from}_filtrados${where}
   GROUP BY ${by}
), anterior AS (
  SELECT ${by},
${cols(`${from}_anterior`)}
    FROM ${from}_anterior${where}
   GROUP BY ${by}
), grupos AS (
  SELECT ${by} FROM atual UNION SELECT ${by} FROM anterior
)
SELECT ${o.by.map((b) => `g.${b}`).join(", ")},
${[
  ...o.metrics.map(
    (m, i) => `       ${m.as}(${value("p", m, i)}, ${value("a", m, i)}) AS ${m.name}`,
  ),
  ...(o.current ?? []).map(([, n], i) => `       a.x${i + 1} AS ${n}`),
].join(",\n")}
  FROM grupos g
  LEFT JOIN atual a ON ${o.by.map((b) => `a.${b} IS g.${b}`).join(" AND ")}
  LEFT JOIN anterior p ON ${o.by.map((b) => `p.${b} IS g.${b}`).join(" AND ")}
 ORDER BY ${o.order ?? "a.m1 DESC"}${o.limit ? `\n LIMIT ${o.limit}` : ""}`;
}

const TABLE = { chart: "table", width: "full", height: 420 } as const;
/** Uma linha por equipe: poucas linhas, colunas largas. */
const SHORT = { chart: "table", width: "full", height: 260 } as const;
const HALF = { chart: "table", width: "md", height: 420 } as const;
/** Mesmo recorte das queries de técnicos em uso: solucionados, sem os vinculados (duplicados). */
const ATTENDED = "situacao = 'Solucionado' AND vinculado = 0";
/** Os 20 clientes com mais chamados no período: a mesma lista, na mesma ordem, em todos os quadros. */
const TOP_CLIENTS = `topo AS (
  SELECT cliente, COUNT(*) AS chamados,
         ROW_NUMBER() OVER (ORDER BY COUNT(*) DESC, cliente) AS posicao
    FROM clientes_filtrados
   GROUP BY cliente
   ORDER BY posicao
   LIMIT 20
)`;

export const READY_QUERIES: ReadyQuery[] = [
  // ----- Equipes e técnicos
  {
    id: "pronto:primeira-resposta-solucao",
    name: "Primeira resposta e solução",
    description:
      "Chamados solucionados e tempos médios por técnico, comparados com o período anterior.",
    needs: "history",
    view: TABLE,
    sql: compare({
      by: ["equipe", "tecnico"],
      where: ATTENDED,
      metrics: [
        count(),
        time("primeira_resposta", "horas_resposta"),
        time("resolucao", "horas_atendimento"),
        time("tempo_nossa_mao", "horas_nossa_mao"),
      ],
      order: "g.equipe, a.m1 DESC",
    }),
  },
  {
    id: "pronto:melhorias",
    name: "Melhorias em %",
    description: "Evolução dos tempos por técnico e os chamados ainda não solucionados.",
    needs: "replies",
    view: { ...TABLE, ticketColumns: ["chamados_em_aberto"] },
    sql: compare({
      by: ["equipe", "tecnico"],
      metrics: [
        count(),
        time("primeira_resposta", "horas_resposta"),
        {
          name: "indicador_resposta",
          expr: "ROUND(AVG(horas_resposta) * 3600)",
          as: "tendencia",
        },
        time("resolucao", "horas_atendimento"),
        {
          name: "indicador_resolucao",
          expr: "ROUND(AVG(horas_atendimento) * 3600)",
          as: "tendencia",
        },
      ],
      current: [
        ["SUM(situacao = 'Solucionado')", "solucionados"],
        ["SUM(situacao = 'Em aberto')", "nao_solucionados"],
        ["GROUP_CONCAT(CASE WHEN situacao = 'Em aberto' THEN id END, ', ')", "chamados_em_aberto"],
      ],
      order: "g.equipe, a.m1 DESC",
    }),
  },
  {
    id: "pronto:reabertos-equipe",
    name: "Chamados reabertos",
    description: "Total, reabertos e taxa de reabertura por equipe.",
    needs: "reopenings",
    view: SHORT,
    sql: compare({
      by: ["equipe"],
      metrics: [
        count(),
        { name: "reabertos", expr: "SUM(reaberto)", as: "comparar" },
        pct("taxa_reabertura", "reaberto"),
      ],
    }),
  },
  {
    id: "pronto:tendencia-nossa-mao",
    name: "Tendência do tempo na nossa mão",
    description: "Melhorou quando o tempo médio caiu em relação ao período anterior.",
    needs: "history",
    view: HALF,
    sql: compare({
      by: ["equipe", "tecnico"],
      where: ATTENDED,
      metrics: [
        time("tempo_nossa_mao", "horas_nossa_mao"),
        { name: "indicador", expr: "ROUND(AVG(horas_nossa_mao) * 3600)", as: "tendencia" },
      ],
      order: "g.equipe, g.tecnico",
    }),
  },
  {
    id: "pronto:carga-tecnico",
    name: "Carga de chamados ativos por técnico",
    description: "Chamados em aberto agora.",
    view: HALF,
    sql: `SELECT tecnico, equipe,
       COUNT(*) AS em_aberto,
       SUM(status LIKE 'Em atendimento%') AS atendendo,
       SUM(status = 'Pendente') AS pendentes,
       SUM(fora_do_sla) AS fora_do_sla
  FROM chamados_sem_periodo
 WHERE situacao = 'Em aberto'
 GROUP BY tecnico, equipe
 ORDER BY em_aberto DESC`,
  },
  {
    id: "pronto:reabertura-tecnico",
    name: "Taxa de reabertura por técnico",
    description: "Reabertos sobre o total de chamados de cada técnico.",
    needs: "reopenings",
    view: HALF,
    sql: compare({
      by: ["tecnico", "equipe"],
      metrics: [
        count(),
        { name: "reabertos", expr: "SUM(reaberto)", as: "comparar" },
        pct("taxa_reabertura", "reaberto"),
      ],
      order: "a.m2 DESC, a.m1 DESC",
    }),
  },
  {
    id: "pronto:reabertura-categoria",
    name: "Taxa de reabertura por categoria",
    description: "Reabertos sobre o total de chamados de cada categoria.",
    needs: "reopenings",
    view: HALF,
    sql: compare({
      by: ["categoria"],
      metrics: [
        count(),
        { name: "reabertos", expr: "SUM(reaberto)", as: "comparar" },
        pct("taxa_reabertura", "reaberto"),
      ],
      order: "a.m2 DESC, a.m1 DESC",
    }),
  },
  {
    id: "pronto:transferencias-resumo",
    name: "Taxa de transferências",
    description:
      "Chamados que passaram por mais de uma equipe ou técnico. Triagem e Outros não contam.",
    needs: "history",
    view: SHORT,
    sql: compare({
      by: ["equipe"],
      metrics: [
        count(),
        {
          name: "transferidos",
          expr: "SUM(trocas_equipe > 0 OR trocas_tecnico > 0)",
          as: "comparar",
        },
        pct("taxa_transferencia", "trocas_equipe > 0 OR trocas_tecnico > 0"),
      ],
    }),
  },
  {
    id: "pronto:transferencias-detalhe",
    name: "Transferências entre equipes e técnicos",
    description: "De quem para quem, e quanto tempo o chamado ficou antes de cada troca.",
    needs: "history",
    view: { ...TABLE, ticketColumns: ["numeros"] },
    sql: `SELECT t.tipo, t.de, t.para,
       COUNT(*) AS transferencias,
       duracao(AVG(t.horas) * 3600) AS tempo_antes_da_troca,
       GROUP_CONCAT(DISTINCT c.id) AS numeros
  FROM transferencias t
  JOIN chamados_filtrados c ON c.id = t.chamado
 GROUP BY t.tipo, t.de, t.para
 ORDER BY t.tipo, transferencias DESC
 LIMIT 100`,
  },
  // ----- Categorias
  {
    id: "pronto:chamados-categoria",
    name: "Quantidade de chamados de atendimento por categoria",
    description: "Volume e tempos médios por categoria.",
    needs: "history",
    view: TABLE,
    sql: compare({
      by: ["categoria"],
      metrics: [
        count(),
        time("atendimento_medio", "horas_atendimento"),
        time("tempo_nossa_mao", "horas_nossa_mao"),
      ],
    }),
  },
  {
    id: "pronto:tempo-categoria",
    name: "Tempo de atendimento por categoria",
    description: "Total de horas gastas em cada categoria.",
    needs: "history",
    view: TABLE,
    sql: compare({
      by: ["categoria"],
      metrics: [
        count(),
        { name: "horas_de_atendimento", expr: "ROUND(SUM(horas_atendimento))", as: "comparar" },
        { name: "horas_na_nossa_mao", expr: "ROUND(SUM(horas_nossa_mao))", as: "comparar" },
      ],
      order: "a.m2 DESC",
    }),
  },
  {
    id: "pronto:top-categorias",
    name: "Top 10 categorias mais abertas",
    description: "As categorias com mais chamados abertos e a parte de cada uma no total.",
    needs: "history",
    view: TABLE,
    sql: compare({
      by: ["categoria"],
      metrics: [
        count(),
        {
          name: "parte_do_total",
          // com uma categoria no filtro, o total ainda é o de todas elas
          expr: (table) => `100.0 * COUNT(*) / (SELECT COUNT(*) FROM ${table}_sem_categoria)`,
          as: "comparar_pct",
        },
        time("atendimento_medio", "horas_atendimento"),
        time("tempo_nossa_mao", "horas_nossa_mao"),
      ],
      limit: 10,
    }),
  },
  // ----- SLA
  {
    id: "pronto:sla-equipe-tecnico",
    name: "Cumprimento de SLA por equipe e técnico",
    description:
      "Percentual dentro do prazo, sobre todos (em aberto conta como fora depois de vencer) e só sobre os solucionados.",
    view: TABLE,
    sql: compare({
      by: ["equipe", "tecnico"],
      metrics: [
        count(),
        { name: "fora_do_prazo", expr: "SUM(fora_do_sla)", as: "comparar" },
        pct("dentro_do_sla", "1 - fora_do_sla"),
        // mesma conta do SLA da Visão geral: só os solucionados
        pct(
          "sla_dos_solucionados",
          "CASE WHEN situacao = 'Solucionado' THEN 1 - fora_do_sla END",
          "SUM(situacao = 'Solucionado')",
        ),
      ],
      order: "g.equipe, a.m3 DESC",
    }),
  },
  {
    id: "pronto:categorias-fora-sla",
    name: "Categorias que passaram do SLA",
    description: "Chamados fora do prazo e atraso médio, em horas corridas.",
    needs: "history",
    view: TABLE,
    sql: compare({
      by: ["categoria"],
      where: "fora_do_sla = 1",
      metrics: [
        count("fora_do_prazo"),
        time("atraso_medio", "horas_atraso"),
        time("atraso_nossa_mao", "horas_atraso_nossa_mao"),
      ],
    }),
  },
  {
    id: "pronto:primeiro-contato",
    name: "Resolução no primeiro contato",
    description: "Solucionados com até uma resposta pública, sem reabertura nem troca de equipe.",
    needs: "replies",
    view: TABLE,
    sql: compare({
      by: ["categoria"],
      where: "situacao = 'Solucionado'",
      metrics: [
        count("solucionados"),
        { name: "no_primeiro_contato", expr: "SUM(primeiro_contato)", as: "comparar" },
        pct("taxa_primeiro_contato", "primeiro_contato"),
      ],
    }),
  },
  // ----- Clientes
  {
    id: "pronto:cliente-categoria",
    name: "Quantidade de chamados por cliente e categoria",
    description: "Total de cada cliente e a divisão por categoria, contra o período anterior.",
    view: TABLE,
    sql: compare({
      from: "clientes",
      by: ["cliente", "categoria"],
      metrics: [{ ...count("total_do_cliente"), totalBy: "cliente" }, count()],
      order: "SUM(a.m1) OVER (PARTITION BY g.cliente) DESC, g.cliente, a.m2 DESC",
      limit: 500,
    }),
  },
  {
    id: "pronto:top-clientes-abertos",
    name: "Top 20 clientes: chamados abertos",
    description: "Os 20 com mais chamados no período e o que cada um tem em aberto agora.",
    view: TABLE,
    sql: `WITH ${TOP_CLIENTS}
SELECT t.posicao, t.cliente,
       t.chamados AS total_no_periodo,
       COUNT(c.id) AS em_aberto,
       COUNT(CASE WHEN c.dias_em_aberto <= 5 THEN 1 END) AS ate_5_dias,
       COUNT(CASE WHEN c.dias_em_aberto > 5 AND c.dias_em_aberto <= 10 THEN 1 END) AS mais_de_5_dias,
       COUNT(CASE WHEN c.dias_em_aberto > 10 AND c.dias_em_aberto <= 15 THEN 1 END) AS mais_de_10_dias,
       COUNT(CASE WHEN c.dias_em_aberto > 15 THEN 1 END) AS mais_de_15_dias
  FROM topo t
  LEFT JOIN clientes_sem_periodo c ON c.cliente = t.cliente AND c.situacao = 'Em aberto'
 GROUP BY t.posicao, t.cliente, t.chamados
 ORDER BY t.posicao`,
  },
  {
    id: "pronto:top-clientes-categorias",
    name: "Top 3 categorias dos Top 20 clientes",
    description: "Os 20 com mais chamados no período e as categorias que mais pesam em cada um.",
    view: TABLE,
    sql: `WITH ${TOP_CLIENTS}, categorias AS (
  SELECT cliente, categoria || ' (' || COUNT(*) || ')' AS texto,
         ROW_NUMBER() OVER (PARTITION BY cliente ORDER BY COUNT(*) DESC, categoria) AS n
    FROM clientes_filtrados
   GROUP BY cliente, categoria
)
SELECT t.posicao, t.cliente, t.chamados,
       MAX(CASE WHEN k.n = 1 THEN k.texto END) AS primeira_categoria,
       MAX(CASE WHEN k.n = 2 THEN k.texto END) AS segunda_categoria,
       MAX(CASE WHEN k.n = 3 THEN k.texto END) AS terceira_categoria
  FROM topo t
  JOIN categorias k ON k.cliente = t.cliente AND k.n <= 3
 GROUP BY t.posicao, t.cliente, t.chamados
 ORDER BY t.posicao`,
  },
  {
    id: "pronto:top-clientes-solucionados",
    name: "Chamados solucionados dos Top 20 clientes (últimos 30 dias)",
    description:
      "Os 20 com mais chamados no período. Soluções sempre dos últimos 30 dias, por dias corridos.",
    view: TABLE,
    sql: `WITH ${TOP_CLIENTS}
SELECT t.posicao, t.cliente,
       COUNT(c.id) AS solucionados,
       COUNT(CASE WHEN c.horas_solucao <= 5 * 24 THEN 1 END) AS ate_5_dias,
       COUNT(CASE WHEN c.horas_solucao > 5 * 24 AND c.horas_solucao <= 10 * 24 THEN 1 END) AS de_6_a_10_dias,
       COUNT(CASE WHEN c.horas_solucao > 10 * 24 AND c.horas_solucao <= 15 * 24 THEN 1 END) AS de_11_a_15_dias,
       COUNT(CASE WHEN c.horas_solucao > 15 * 24 THEN 1 END) AS mais_de_15_dias
  FROM topo t
  LEFT JOIN clientes_sem_periodo c
    ON c.cliente = t.cliente AND c.dia_solucao > date(curdate(), '-30 days')
 GROUP BY t.posicao, t.cliente
 ORDER BY t.posicao`,
  },
  // ----- Evolução e backlog
  {
    id: "pronto:backlog",
    name: "Backlog total e idade média",
    description: "Chamados em aberto agora.",
    view: { chart: "kpi", width: "full", height: 130, kpiMode: "first" },
    sql: `SELECT COUNT(*) AS em_aberto,
       ROUND(AVG(dias_em_aberto), 1) AS idade_media_em_dias,
       COALESCE(SUM(dias_em_aberto > 15), 0) AS mais_de_15_dias,
       COALESCE(SUM(status = 'Pendente'), 0) AS pendentes,
       COALESCE(SUM(fora_do_sla), 0) AS fora_do_sla
  FROM chamados_sem_periodo
 WHERE situacao = 'Em aberto'`,
  },
  {
    id: "pronto:abertos-resolvidos-grafico",
    name: "Abertos e resolvidos mês a mês",
    description: "Últimos 12 meses.",
    view: { chart: "bar", width: "md", height: 360, labelColumn: "mes" },
    sql: monthly(),
  },
  {
    id: "pronto:abertos-resolvidos-saldo",
    name: "Saldo mensal: abertos menos resolvidos",
    description: "Saldo positivo significa que a fila cresceu.",
    view: { chart: "table", width: "md", height: 360 },
    sql: monthly(true),
  },
  {
    id: "pronto:ultimos-7-dias",
    name: "Chamados dos últimos 7 dias",
    description: "Não solucionados: abertos no dia que continuam em aberto.",
    view: { chart: "bar", width: "full", height: 300, labelColumn: "dia" },
    sql: `WITH RECURSIVE dias(d) AS (
  SELECT date(curdate(), '-6 days')
  UNION ALL
  SELECT date(d, '+1 day') FROM dias WHERE d < curdate()
)
SELECT date_format(d, '%d/%m') AS dia,
       (SELECT COUNT(*) FROM chamados_sem_periodo WHERE dia = dias.d) AS abertos,
       (SELECT COUNT(*) FROM chamados_sem_periodo WHERE dia_solucao = dias.d) AS resolvidos,
       (SELECT COUNT(*) FROM chamados_sem_periodo WHERE dia = dias.d AND situacao = 'Em aberto') AS nao_solucionados
  FROM dias
 ORDER BY d`,
  },
  {
    id: "pronto:tempo-pendente",
    name: "Tempo parado em Pendente",
    description:
      "Espera por cliente ou terceiro: total e média por chamado, ao lado do tempo da equipe.",
    needs: "history",
    view: SHORT,
    sql: compare({
      by: ["equipe"],
      where: ATTENDED,
      metrics: [
        { name: "com_espera", expr: "SUM(horas_pendente > 0)", as: "comparar" },
        {
          name: "total_em_pendente",
          expr: "SUM(horas_pendente) * 3600",
          as: "comparar_tempo",
        },
        time("media_em_pendente", "horas_pendente"),
        time("media_total", "horas_atendimento"),
        time("media_nossa_mao", "horas_nossa_mao"),
      ],
    }),
  },
  {
    id: "pronto:mapa-de-calor",
    name: "Abertura por dia da semana e hora",
    description: "Quando os chamados são abertos. Use o filtro de equipe para ver cada uma.",
    view: { chart: "heatmap", width: "full", height: 350, labelColumn: "dia_semana" },
    sql: `WITH dias(n, dia_semana) AS (
  VALUES (0, 'Segunda'), (1, 'Terça'), (2, 'Quarta'), (3, 'Quinta'),
         (4, 'Sexta'), (5, 'Sábado'), (6, 'Domingo')
)
SELECT d.dia_semana,
${Array.from({ length: 24 }, (_, h) => `       COALESCE(SUM(c.hora = ${h}), 0) AS "${h}h"`).join(",\n")}
  FROM dias d
  LEFT JOIN chamados_filtrados c ON c.dia_semana = d.dia_semana
 GROUP BY d.n, d.dia_semana
 ORDER BY d.n`,
  },
];

/** Abertos pela data de abertura e resolvidos pela data da solução, nos últimos 12 meses. */
function monthly(balance = false): string {
  return `WITH RECURSIVE meses(m) AS (
  SELECT max(date(curdate(), 'start of month', '-11 months'), (SELECT min(mes) || '-01' FROM chamados))
  UNION ALL
  SELECT date(m, '+1 month') FROM meses WHERE m < date(curdate(), 'start of month')
), abertos AS (
  SELECT mes, COUNT(*) AS n FROM chamados_sem_periodo GROUP BY mes
), resolvidos AS (
  SELECT mes_solucao AS mes, COUNT(*) AS n FROM chamados_sem_periodo GROUP BY mes_solucao
)
SELECT date_format(m, '%m/%Y') AS mes,
       COALESCE(a.n, 0) AS abertos,
       COALESCE(r.n, 0) AS resolvidos${balance ? ",\n       COALESCE(a.n, 0) - COALESCE(r.n, 0) AS saldo" : ""}
  FROM meses
  LEFT JOIN abertos a ON a.mes = substr(m, 1, 7)
  LEFT JOIN resolvidos r ON r.mes = substr(m, 1, 7)
 ORDER BY m${balance ? " DESC" : ""}`;
}

export const readyQuery = (id: string) => READY_QUERIES.find((q) => q.id === id);

export interface ReadyPanel {
  key: string;
  name: string;
  description: string;
  /** Consultas do painel; um texto que não é id abre uma seção. */
  items: string[];
}

export const READY_PANELS: ReadyPanel[] = [
  {
    key: "equipes",
    name: "Equipes e técnicos",
    description: "Tempos, melhorias, reaberturas, transferências e carga de cada técnico.",
    items: [
      "# Desempenho",
      "pronto:primeira-resposta-solucao",
      "pronto:melhorias",
      "pronto:tendencia-nossa-mao",
      "pronto:carga-tecnico",
      "# Reaberturas",
      "pronto:reabertos-equipe",
      "pronto:reabertura-tecnico",
      "pronto:reabertura-categoria",
      "# Transferências",
      "pronto:transferencias-resumo",
      "pronto:transferencias-detalhe",
    ],
  },
  {
    key: "categorias",
    name: "Categorias",
    description: "Volume e tempo de atendimento por categoria.",
    items: ["pronto:top-categorias", "pronto:chamados-categoria", "pronto:tempo-categoria"],
  },
  {
    key: "sla",
    name: "SLA e eficiência",
    description: "Cumprimento de prazo, atrasos e resolução no primeiro contato.",
    items: ["pronto:sla-equipe-tecnico", "pronto:categorias-fora-sla", "pronto:primeiro-contato"],
  },
  {
    key: "clientes",
    name: "Clientes",
    description: "Quem mais abre chamados, o que está parado e o que foi resolvido.",
    items: [
      "pronto:top-clientes-abertos",
      "pronto:top-clientes-categorias",
      "pronto:top-clientes-solucionados",
      "pronto:cliente-categoria",
    ],
  },
  {
    key: "evolucao",
    name: "Evolução e backlog",
    description: "Fila atual, saldo mensal, espera por terceiros e horários de pico.",
    items: [
      "pronto:backlog",
      "pronto:abertos-resolvidos-grafico",
      "pronto:abertos-resolvidos-saldo",
      "pronto:ultimos-7-dias",
      "pronto:tempo-pendente",
      "pronto:mapa-de-calor",
    ],
  },
];

export function readyWidget(q: ReadyQuery): QueryWidget {
  return newQueryWidget({ title: q.name, queryId: q.id, ...q.view });
}

export function buildReadyPanel(p: ReadyPanel, visibility: Panel["visibility"]): Panel {
  const now = new Date().toISOString();
  return {
    id: newId("p"),
    name: p.name,
    description: p.description,
    visibility,
    widgets: p.items.map<Widget>((item) =>
      item.startsWith("# ")
        ? { id: newId("s"), kind: "section", title: item.slice(2) }
        : readyWidget(readyQuery(item)!),
    ),
    createdAt: now,
    updatedAt: now,
  };
}

/** Painel pronto que já existe (pelas consultas que usa, mesmo que tenha sido renomeado). */
export const hasReadyPanel = (panels: Panel[], p: ReadyPanel): boolean =>
  panels.some((x) =>
    x.widgets.some(
      (w) => w.kind === "query" && w.queryId === p.items.find((i) => !i.startsWith("# ")),
    ),
  );
