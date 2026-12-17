-- ===========================================================================
-- Consultas prontas para colar em "Adicionar gráfico → Consulta SQL Direta".
-- Funcionam no banco fictício e nas tabelas equivalentes de um GLPI 10 real.
-- ===========================================================================

-- 1) Chamados por status (tabela ou pizza)
SELECT CASE status
         WHEN 1 THEN 'Novo' WHEN 2 THEN 'Em atendimento' WHEN 3 THEN 'Planejado'
         WHEN 4 THEN 'Pendente' WHEN 5 THEN 'Solucionado' WHEN 6 THEN 'Fechado'
       END AS status,
       COUNT(*) AS chamados
FROM glpi_tickets
WHERE is_deleted = 0
GROUP BY status
ORDER BY status;

-- 2) Volume mensal nos últimos 12 meses (linhas ou barras)
SELECT DATE_FORMAT(date, '%Y-%m') AS mes, COUNT(*) AS chamados
FROM glpi_tickets
WHERE is_deleted = 0 AND date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
GROUP BY mes
ORDER BY mes;

-- 3) Chamados por equipe atribuída (barras)
SELECT g.name AS equipe, COUNT(*) AS chamados
FROM glpi_tickets t
JOIN glpi_groups_tickets gt ON gt.tickets_id = t.id AND gt.type = 2
JOIN glpi_groups g ON g.id = gt.groups_id
WHERE t.is_deleted = 0
GROUP BY g.name
ORDER BY chamados DESC;

-- 4) % dentro do SLA de 24 h por categoria (barras)
SELECT c.name AS categoria,
       ROUND(100 * SUM(t.solve_delay_stat <= 86400) / COUNT(*), 1) AS pct_dentro_sla
FROM glpi_tickets t
JOIN glpi_itilcategories c ON c.id = t.itilcategories_id
WHERE t.is_deleted = 0 AND t.status IN (5, 6)
GROUP BY c.name
ORDER BY pct_dentro_sla;

-- 5) Tempo médio de solução (h) por técnico (barras)
SELECT CONCAT(u.firstname, ' ', u.realname) AS tecnico,
       ROUND(AVG(t.solve_delay_stat) / 3600, 1) AS horas_media
FROM glpi_tickets t
JOIN glpi_tickets_users tu ON tu.tickets_id = t.id AND tu.type = 2
JOIN glpi_users u ON u.id = tu.users_id
WHERE t.is_deleted = 0 AND t.status IN (5, 6)
GROUP BY tecnico
ORDER BY horas_media DESC;

-- 6) Chamados em aberto há mais de 24 h (tabela)
SELECT t.id, t.name AS titulo, e.name AS cliente, t.date AS abertura,
       ROUND(TIMESTAMPDIFF(MINUTE, t.date, NOW()) / 60, 1) AS horas_em_aberto
FROM glpi_tickets t
JOIN glpi_entities e ON e.id = t.entities_id
WHERE t.is_deleted = 0 AND t.status NOT IN (5, 6)
  AND t.date < NOW() - INTERVAL 24 HOUR
ORDER BY t.date;
