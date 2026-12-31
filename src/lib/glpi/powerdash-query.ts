const HISTORY_COLUMNS = `,
    COUNT(DISTINCT v.id) AS vinculado,
    MIN(f.primeira) AS primeira_resposta,
    COALESCE(MAX(n.total), 0) AS interacoes,
    MAX(h.hist_status) AS historico_status,
    MAX(h.hist_equipes) AS historico_equipes,
    MAX(h.hist_tecnicos) AS historico_tecnicos`;

const HISTORY_JOINS = `LEFT JOIN glpi_tickets_tickets v ON v.tickets_id_1 = t.id
LEFT JOIN (
    SELECT items_id, users_id, MIN(date) AS primeira
    FROM glpi_itilfollowups
    WHERE itemtype = 'Ticket' AND is_private = 0
    GROUP BY items_id, users_id
) f ON f.items_id = t.id AND f.users_id = tu.users_id
LEFT JOIN (
    SELECT items_id, COUNT(*) AS total
    FROM glpi_itilfollowups
    WHERE itemtype = 'Ticket' AND is_private = 0
    GROUP BY items_id
) n ON n.items_id = t.id
LEFT JOIN (
    SELECT
        items_id,
        GROUP_CONCAT(CASE WHEN id_search_option = 12 THEN CONCAT(new_value, '|', DATE_FORMAT(date_mod, '%y%m%d%H%i%s')) END) AS hist_status,
        GROUP_CONCAT(CASE WHEN id_search_option = 8 THEN CONCAT(CASE WHEN linked_action = 16 THEN CONCAT('-', old_value) ELSE CONCAT('+', new_value) END, '|', DATE_FORMAT(date_mod, '%y%m%d%H%i%s')) END) AS hist_equipes,
        GROUP_CONCAT(CASE WHEN id_search_option = 5 THEN CONCAT(CASE WHEN linked_action = 16 THEN CONCAT('-', old_value) ELSE CONCAT('+', new_value) END, '|', DATE_FORMAT(date_mod, '%y%m%d%H%i%s')) END) AS hist_tecnicos
    FROM glpi_logs
    WHERE itemtype = 'Ticket'
      AND id_search_option IN (5, 8, 12)
      AND date_mod >= DATE_SUB(CURDATE(), INTERVAL 24 MONTH)
    GROUP BY items_id
) h ON h.items_id = t.id
`;

/**
 * Query do PowerDash que alimenta o painel: uma linha por chamado, sem descrições nem e-mails.
 * Sem subconsultas no SELECT, que o PowerDash recusa. A equipe é a do técnico (como nos
 * comparativos já usados); sem técnico, vale o grupo atribuído ao chamado.
 * O histórico (glpi_logs: 12 = status, 8 = equipe, 5 = técnico) vai em texto; o painel faz as contas.
 */
const ticketsSql = (history: boolean) => `SELECT
    t.id AS numero,
    t.name AS titulo,
    t.date AS abertura,
    t.solvedate AS solucao,
    t.date_mod AS atualizacao,
    t.time_to_resolve AS prazo_sla,
    t.status AS status,
    t.priority AS prioridade,
    t.type AS tipo,
    t.takeintoaccount_delay_stat AS segundos_primeira_resposta,
    COALESCE(MIN(eq.name), MIN(ga.name)) AS equipe,
    MIN(COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.firstname, ''), ' ', COALESCE(u.realname, ''))), ''), u.name)) AS tecnico,
    MIN(COALESCE(NULLIF(TRIM(CONCAT(COALESCE(r.firstname, ''), ' ', COALESCE(r.realname, ''))), ''), r.name)) AS requerente,
    c.completename AS categoria,
    e.name AS cliente,
    l.name AS localizacao,
    COUNT(DISTINCT s.id) AS reaberturas${history ? HISTORY_COLUMNS : ""}
FROM glpi_tickets t
LEFT JOIN glpi_tickets_users tu ON tu.tickets_id = t.id AND tu.type = 2
LEFT JOIN glpi_users u ON u.id = tu.users_id
LEFT JOIN glpi_groups_users gu ON gu.users_id = u.id
LEFT JOIN glpi_groups eq ON eq.id = gu.groups_id AND eq.name IN ('Sistemas', 'Infraestrutura', 'Inovação')
LEFT JOIN glpi_groups_tickets gt ON gt.tickets_id = t.id AND gt.type = 2
LEFT JOIN glpi_groups ga ON ga.id = gt.groups_id
LEFT JOIN glpi_tickets_users tr ON tr.tickets_id = t.id AND tr.type = 1
LEFT JOIN glpi_users r ON r.id = tr.users_id
LEFT JOIN glpi_itilcategories c ON c.id = t.itilcategories_id
LEFT JOIN glpi_entities e ON e.id = t.entities_id
LEFT JOIN glpi_locations l ON l.id = t.locations_id
LEFT JOIN glpi_itilsolutions s ON s.items_id = t.id AND s.itemtype = 'Ticket' AND s.status = 4
${history ? HISTORY_JOINS : ""}WHERE t.is_deleted = 0
  AND t.date >= DATE_SUB(CURDATE(), INTERVAL 24 MONTH)
GROUP BY t.id, t.name, t.date, t.solvedate, t.date_mod, t.time_to_resolve, t.status,
         t.priority, t.type, t.takeintoaccount_delay_stat, c.completename, e.name, l.name
ORDER BY t.id`;

export const POWERDASH_TICKETS_SQL = ticketsSql(true);

/** Reserva, sem o histórico: para um PowerDash que recuse a completa. */
export const POWERDASH_TICKETS_SIMPLE_SQL = ticketsSql(false);
