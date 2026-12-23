/**
 * Query do PowerDash que alimenta o painel: uma linha por chamado, sem descrições nem e-mails.
 * Sem subconsultas no SELECT, que o PowerDash recusa. A equipe é a do técnico (como nos
 * comparativos já usados); sem técnico, vale o grupo atribuído ao chamado.
 */
export const POWERDASH_TICKETS_SQL = `SELECT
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
    c.name AS categoria,
    e.name AS cliente,
    l.name AS localizacao,
    COUNT(DISTINCT s.id) AS reaberturas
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
WHERE t.is_deleted = 0
  AND t.date >= DATE_SUB(CURDATE(), INTERVAL 24 MONTH)
GROUP BY t.id, t.name, t.date, t.solvedate, t.date_mod, t.time_to_resolve, t.status,
         t.priority, t.type, t.takeintoaccount_delay_stat, c.name, e.name, l.name
ORDER BY t.id`;
