-- ===========================================================================
-- Dados FICTÍCIOS (determinísticos). Datas relativas ao momento da criação do
-- contêiner: cerca de 3.000 chamados distribuídos nos últimos 14 meses.
-- Usa a engine SEQUENCE do MariaDB (tabelas seq_1_to_N).
-- ===========================================================================
SET NAMES utf8mb4;

INSERT INTO glpi_entities (id, name, completename, entities_id, level) VALUES
  (0, 'Raiz', 'Raiz', 0, 0),
  (1, 'Hotel Sol', 'Raiz > Hotel Sol', 0, 1),
  (2, 'Pousada Mar Azul', 'Raiz > Pousada Mar Azul', 0, 1),
  (3, 'Agência Centro', 'Raiz > Agência Centro', 0, 1),
  (4, 'Resort Lagoa', 'Raiz > Resort Lagoa', 0, 1),
  (5, 'Matriz PontesTur', 'Raiz > Matriz PontesTur', 0, 1),
  (6, 'Filial Norte', 'Raiz > Filial Norte', 0, 1);

INSERT INTO glpi_groups (id, name, completename) VALUES
  (1, 'Sistemas', 'TI > Sistemas'),
  (2, 'Infraestrutura', 'TI > Infraestrutura'),
  (3, 'Inovação', 'TI > Inovação'),
  (4, 'Service Desk', 'TI > Service Desk');

INSERT INTO glpi_itilcategories (id, name, completename) VALUES
  (1, 'Rede', 'Infraestrutura > Rede'),
  (2, 'E-mail', 'Serviços > E-mail'),
  (3, 'Acesso/Senha', 'Serviços > Acesso/Senha'),
  (4, 'Impressora', 'Equipamentos > Impressora'),
  (5, 'ERP', 'Sistemas > ERP'),
  (6, 'Hardware', 'Equipamentos > Hardware'),
  (7, 'Telefonia', 'Infraestrutura > Telefonia'),
  (8, 'Software', 'Sistemas > Software');

-- Técnicos (1–8) e requerentes por departamento (11–17)
INSERT INTO glpi_users (id, name, firstname, realname) VALUES
  (1, 'ana.ribeiro', 'Ana', 'Ribeiro'),
  (2, 'bruno.lima', 'Bruno', 'Lima'),
  (3, 'carlos.souza', 'Carlos', 'Souza'),
  (4, 'diego.alves', 'Diego', 'Alves'),
  (5, 'elisa.martins', 'Elisa', 'Martins'),
  (6, 'fernanda.costa', 'Fernanda', 'Costa'),
  (7, 'gabriel.rocha', 'Gabriel', 'Rocha'),
  (8, 'helena.dias', 'Helena', 'Dias'),
  (11, 'recepcao', 'Recepção', NULL),
  (12, 'financeiro', 'Financeiro', NULL),
  (13, 'reservas', 'Reservas', NULL),
  (14, 'comercial', 'Comercial', NULL),
  (15, 'rh', 'RH', NULL),
  (16, 'diretoria', 'Diretoria', NULL),
  (17, 'operacoes', 'Operações', NULL);

-- ---------------------------------------------------------------------------
-- Chamados
-- ---------------------------------------------------------------------------
CREATE TEMPORARY TABLE tmp_t AS
SELECT
  s.seq AS n,
  -- abertura: espalhada em ~420 dias, sempre em horário comercial
  TIMESTAMP(
    DATE(NOW() - INTERVAL FLOOR(POW(RAND(s.seq * 3), 0.9) * 420) DAY),
    SEC_TO_TIME((7 + FLOOR(RAND(s.seq * 5) * 12)) * 3600 + FLOOR(RAND(s.seq * 17) * 3600))
  ) AS opened,
  1 + FLOOR(RAND(s.seq * 7) * 8) AS cat,
  1 + FLOOR(RAND(s.seq * 11) * 4) AS grp,
  1 + FLOOR(RAND(s.seq * 13) * 6) AS ent,
  11 + FLOOR(RAND(s.seq * 19) * 7) AS req,
  RAND(s.seq * 23) AS r_sol,
  RAND(s.seq * 29) AS r_ok,
  RAND(s.seq * 31) AS r_fr,
  RAND(s.seq * 37) AS r_title,
  RAND(s.seq * 41) AS r_tech,
  RAND(s.seq * 43) AS r_close,
  RAND(s.seq * 47) AS r_prio,
  RAND(s.seq * 53) AS r_reopen
FROM seq_1_to_3000 s;

CREATE TEMPORARY TABLE tmp_t2 AS
SELECT
  t.*,
  -- horas de solução: maioria rápida, cauda longa; ERP e Rede mais difíceis
  ROUND(POW(t.r_sol, 2.2) * 60 * CASE t.cat WHEN 5 THEN 2.2 WHEN 1 THEN 2.2 WHEN 6 THEN 1.6 ELSE 1 END + 0.3, 2) AS sol_h,
  ROUND((5 + POW(t.r_fr, 2) * 120) * 60) AS fr_sec
FROM tmp_t t
WHERE t.opened <= NOW();

INSERT INTO glpi_tickets
  (id, entities_id, name, date, solvedate, closedate, date_mod, date_creation, status, content,
   urgency, impact, priority, type, itilcategories_id, time_to_resolve, takeintoaccount_delay_stat, solve_delay_stat, is_deleted)
SELECT
  10000 + t.n,
  t.ent,
  ELT(1 + FLOOR(t.r_title * 3),
      ELT(t.cat, 'Sem acesso à internet', 'Caixa de e-mail cheia', 'Redefinir senha', 'Impressora sem toner', 'Erro ao emitir nota', 'Computador não liga', 'Ramal mudo', 'Instalar pacote Office'),
      ELT(t.cat, 'Wi-Fi instável no lobby', 'Não recebe e-mails externos', 'Usuário bloqueado', 'Atolamento de papel', 'Relatório do ERP lento', 'Troca de monitor', 'Configurar ramal novo', 'Atualizar navegador'),
      ELT(t.cat, 'VPN não conecta', 'Configurar assinatura', 'Liberar acesso a pasta', 'Instalar impressora', 'Ajuste de cadastro', 'Teclado com defeito', 'URA com falha', 'Licença expirada')),
  t.opened,
  IF(solved, t.opened + INTERVAL ROUND(t.sol_h * 3600) SECOND, NULL),
  IF(solved AND t.r_close > 0.4, t.opened + INTERVAL ROUND(t.sol_h * 3600) SECOND + INTERVAL 2 DAY, NULL),
  IF(solved, t.opened + INTERVAL ROUND(t.sol_h * 3600) SECOND, t.opened + INTERVAL 1 HOUR),
  t.opened,
  IF(solved, IF(t.r_close > 0.4, 6, 5), 1 + FLOOR(t.r_close * 4)),
  'Chamado fictício gerado para testes.',
  3, 3, prio, IF(t.r_ok > 0.7, 2, 1),
  t.cat,
  -- prazo do SLA conforme a prioridade: alta 8 h, média 24 h, baixa 48 h
  t.opened + INTERVAL CASE WHEN prio >= 4 THEN 8 WHEN prio = 3 THEN 24 ELSE 48 END HOUR,
  t.fr_sec,
  IF(solved, ROUND(t.sol_h * 3600), 0),
  IF(t.r_tech > 0.995, 1, 0)
FROM (
  SELECT x.*,
         (x.opened + INTERVAL ROUND(x.sol_h * 3600) SECOND <= NOW() AND x.r_ok > 0.04) AS solved,
         CASE WHEN x.r_prio < 0.15 THEN 4 WHEN x.r_prio < 0.75 THEN 3 ELSE 2 END AS prio
  FROM tmp_t2 x
) t;

-- Grupo atribuído
INSERT INTO glpi_groups_tickets (tickets_id, groups_id, type)
SELECT 10000 + n, grp, 2 FROM tmp_t2;

-- Requerente (departamento)
INSERT INTO glpi_tickets_users (tickets_id, users_id, type)
SELECT 10000 + n, req, 1 FROM tmp_t2;

-- Técnico atribuído (de acordo com o grupo)
INSERT INTO glpi_tickets_users (tickets_id, users_id, type)
SELECT 10000 + n,
  CASE grp
    WHEN 1 THEN IF(r_tech < 0.5, 1, 2)
    WHEN 2 THEN IF(r_tech < 0.5, 3, 4)
    WHEN 3 THEN 5
    ELSE 6 + FLOOR(r_tech * 3)
  END,
  2
FROM tmp_t2
WHERE r_tech > 0.03; -- ~3% sem técnico atribuído

-- Soluções: ~7% dos solucionados tiveram uma solução recusada antes (reabertura)
INSERT INTO glpi_itilsolutions (itemtype, items_id, content, date_creation, status)
SELECT 'Ticket', t.id, 'Solução recusada pelo requerente (fictício).',
       t.date + INTERVAL GREATEST(1, ROUND(TIMESTAMPDIFF(SECOND, t.date, t.solvedate) / 2)) SECOND, 4
  FROM glpi_tickets t JOIN tmp_t2 x ON t.id = 10000 + x.n
 WHERE t.status IN (5, 6) AND x.r_reopen < 0.07;

INSERT INTO glpi_itilsolutions (itemtype, items_id, content, date_creation, status)
SELECT 'Ticket', t.id, 'Solução aplicada (fictício).', t.solvedate, IF(t.status = 6, 3, 2)
  FROM glpi_tickets t
 WHERE t.status IN (5, 6);

DROP TEMPORARY TABLE tmp_t2;
DROP TEMPORARY TABLE tmp_t;
