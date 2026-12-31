import type { TimeMode } from "./ticket-history";
/**
 * Consultas da Central: SQL livre de leitura sobre a cópia local dos chamados (SQLite).
 * O arquivo consultado é aberto somente para leitura e não contém contas nem configurações;
 * esta validação dá mensagens claras e impede sair da cópia local.
 */
export const LOCAL_MAX_ROWS = 5000;
export const LOCAL_TIMEOUT_MS = 15_000;
export const LOCAL_MAX_SQL = 50_000;

/**
 * Remove comentários e conteúdo entre aspas, para analisar só as palavras da consulta. Tudo em
 * uma única passada: aspas dentro de comentários (e vice-versa) não confundem a análise.
 */
function strip(sql: string): string {
  return sql.replace(
    /'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (m) => (/^(--|\/\*)/.test(m) ? " " : m[0] === "[" ? "[]" : m[0] + m[0]),
  );
}

/** Consulta guardada na Central. */
export interface SavedQuery {
  id: string;
  name: string;
  description?: string;
  sql: string;
  updatedAt: string;
}

export type LocalSqlCheck = { ok: true; sql: string } | { ok: false; error: string };

export function checkLocalSql(input: string): LocalSqlCheck {
  const sql = (input ?? "").trim().replace(/;+\s*$/, "");
  if (!sql) return { ok: false, error: "Escreva uma consulta." };
  if (sql.length > LOCAL_MAX_SQL) return { ok: false, error: "Consulta muito longa." };
  const text = strip(sql);
  if (text.includes(";")) return { ok: false, error: "Execute uma consulta por vez." };
  if (!/^\s*(select|with)\b/i.test(text))
    return { ok: false, error: "A consulta deve começar com SELECT ou WITH." };
  const bad = text.match(
    /\b(attach|detach|pragma|vacuum|insert|update|delete|drop|alter|create)\b/i,
  );
  if (bad)
    return {
      ok: false,
      error: `“${bad[1].toUpperCase()}” não é permitido: a central só lê os dados.`,
    };
  return { ok: true, sql };
}

/** Troca erros comuns de quem escreve MySQL por uma orientação. */
export function explainLocalError(message: string, sql: string): string {
  const tips: string[] = [];
  const text = strip(sql);
  const table = message.match(/no such table: (\S+)/i)?.[1];
  if (table)
    tips.push(
      /^glpi_/i.test(table)
        ? "Aqui a tabela é “chamados” (ou “chamados_filtrados”), não as tabelas do GLPI."
        : "Tabelas disponíveis: chamados, chamados_filtrados, chamados_anterior, chamados_sem_periodo, clientes_filtrados, clientes_anterior, clientes_sem_periodo, transferencias e cobrancas.",
    );
  if (/\binterval\b/i.test(text))
    tips.push(
      "Para somar ou subtrair datas use date(abertura, '-1 month') ou datetime(..., '-7 days').",
    );
  if (/timestampdiff/i.test(text))
    tips.push("Use as colunas prontas horas_solucao e minutos_primeira_resposta, ou DATEDIFF.");
  if (/no such column/i.test(message)) tips.push("Confira o nome na lista de colunas ao lado.");
  return tips.length ? `${message}. ${tips.join(" ")}` : message;
}

export interface QueryTemplate {
  name: string;
  description: string;
  sql: string;
}

/** Modelos prontos: todos seguem os filtros do topo. */
export const QUERY_TEMPLATES: QueryTemplate[] = [
  {
    name: "Técnicos: período atual x anterior",
    description: "Chamados e tempos médios por técnico, comparados com o período anterior.",
    sql: `WITH atual AS (
  SELECT equipe, tecnico, COUNT(*) AS chamados,
         AVG(minutos_primeira_resposta) * 60 AS resposta,
         AVG(horas_solucao) * 3600 AS solucao
    FROM chamados_filtrados
   GROUP BY equipe, tecnico
), anterior AS (
  SELECT equipe, tecnico, COUNT(*) AS chamados,
         AVG(minutos_primeira_resposta) * 60 AS resposta,
         AVG(horas_solucao) * 3600 AS solucao
    FROM chamados_anterior
   GROUP BY equipe, tecnico
)
SELECT a.equipe, a.tecnico,
       comparar(p.chamados, a.chamados) AS chamados,
       comparar_tempo(p.resposta, a.resposta) AS primeira_resposta,
       comparar_tempo(p.solucao, a.solucao) AS resolucao
  FROM atual a
  LEFT JOIN anterior p ON p.equipe = a.equipe AND p.tecnico = a.tecnico
 ORDER BY a.chamados DESC`,
  },
  {
    name: "SLA por equipe",
    description: "Total, fora do SLA e percentual dentro do SLA.",
    sql: `SELECT equipe,
       COUNT(*) AS total,
       SUM(fora_do_sla) AS fora_do_sla,
       ROUND(100.0 * (COUNT(*) - SUM(fora_do_sla)) / COUNT(*), 1) || '%' AS dentro_do_sla
  FROM chamados_filtrados
 GROUP BY equipe
 ORDER BY total DESC`,
  },
  {
    name: "Chamados por prioridade",
    description: "Volume e tempo médio de solução por prioridade.",
    sql: `SELECT COALESCE(prioridade, 'Não informada') AS prioridade,
       COUNT(*) AS total,
       ROUND(AVG(horas_solucao), 1) AS horas_solucao
  FROM chamados_filtrados
 GROUP BY prioridade
 ORDER BY MAX(prioridade_num) DESC`,
  },
  {
    name: "Horário de pico",
    description: "Em que hora do dia os chamados são abertos.",
    sql: `SELECT hora || 'h' AS hora_do_dia, COUNT(*) AS total
  FROM chamados_filtrados
 GROUP BY hora
 ORDER BY hora`,
  },
  {
    name: "Evolução mensal",
    description: "Abertos, solucionados e fora do SLA em cada mês.",
    sql: `SELECT mes,
       COUNT(*) AS abertos,
       SUM(situacao = 'Solucionado') AS solucionados,
       SUM(fora_do_sla) AS fora_do_sla
  FROM chamados_filtrados
 GROUP BY mes
 ORDER BY mes`,
  },
  {
    name: "Quem mais abre chamados",
    description: "Os 20 requerentes com mais chamados.",
    sql: `SELECT COALESCE(requerente, 'Não informado') AS quem_abriu, cliente, COUNT(*) AS total
  FROM chamados_filtrados
 GROUP BY requerente, cliente
 ORDER BY total DESC
 LIMIT 20`,
  },
];

const TIME_NOTES: Record<TimeMode, string> = {
  powerdash: "Tempos com o desconto das queries do PowerDash: cerca de 7 h a menos por chamado.",
  uteis: "Tempos sem as horas de sábado e domingo.",
  corridas: "Tempos em horas corridas.",
};

/** Como os tempos da consulta foram contados; null quando ela não mostra tempos. */
export function timeNote(sql: string, mode: TimeMode): string | null {
  if (/\bhoras_(resposta|atendimento|nossa_mao)\b/i.test(sql)) {
    if (mode === "corridas" || !/\bhoras_pendente\b/i.test(sql)) return TIME_NOTES[mode];
    const waiting = `${TIME_NOTES[mode]} O tempo em Pendente é em horas corridas.`;
    return mode === "uteis" && /\bhoras_nossa_mao\b/i.test(sql)
      ? `${waiting} Na nossa mão, a espera descontada não inclui sábado e domingo.`
      : waiting;
  }
  return /\b(horas_(solucao|pendente|atraso|atraso_nossa_mao)|minutos_primeira_resposta)\b/i.test(
    sql,
  )
    ? TIME_NOTES.corridas
    : null;
}

/** A consulta compara o período escolhido com o anterior. */
export const comparesPeriods = (sql: string) =>
  /\b(comparar(_tempo|_pct)?|tendencia)\s*\(|\b(chamados|clientes)_anterior(_sem_categoria)?\b/i.test(
    sql,
  );

/** Quais filtros do topo a consulta acompanha. */
export type QueryScope = "all" | "no-period" | "none";
export function queryScope(sql: string): QueryScope {
  if (/\b(chamados|clientes)_(filtrados|anterior)(_sem_categoria)?\b|\{\w+\}/i.test(sql))
    return "all";
  return /\b(chamados|clientes)_sem_periodo\b/i.test(sql) ? "no-period" : "none";
}
