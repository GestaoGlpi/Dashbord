-- ===========================================================================
-- Banco GLPI FICTÍCIO para testes do Painel Executivo PontesTur.
-- Subconjunto das tabelas reais do GLPI 10 (mesmos nomes e colunas principais).
-- ===========================================================================
SET NAMES utf8mb4;

CREATE TABLE glpi_entities (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  completename TEXT,
  entities_id INT UNSIGNED NOT NULL DEFAULT 0,
  level INT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE glpi_groups (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  completename TEXT,
  is_assign TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE glpi_itilcategories (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  completename TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE glpi_users (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  firstname VARCHAR(255),
  realname VARCHAR(255),
  is_active TINYINT NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- status: 1 Novo, 2 Em atendimento (atribuído), 3 Em atendimento (planejado), 4 Pendente, 5 Solucionado, 6 Fechado
CREATE TABLE glpi_tickets (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  entities_id INT UNSIGNED NOT NULL DEFAULT 0,
  name VARCHAR(255),
  date DATETIME,
  closedate DATETIME NULL,
  solvedate DATETIME NULL,
  date_mod DATETIME,
  date_creation DATETIME,
  status INT NOT NULL DEFAULT 1,
  content TEXT,
  urgency INT NOT NULL DEFAULT 3,
  impact INT NOT NULL DEFAULT 3,
  priority INT NOT NULL DEFAULT 3,
  type INT NOT NULL DEFAULT 1,
  itilcategories_id INT UNSIGNED NOT NULL DEFAULT 0,
  time_to_resolve DATETIME NULL,
  takeintoaccount_delay_stat INT NOT NULL DEFAULT 0,
  solve_delay_stat INT NOT NULL DEFAULT 0,
  close_delay_stat INT NOT NULL DEFAULT 0,
  is_deleted TINYINT NOT NULL DEFAULT 0,
  KEY date (date),
  KEY status (status),
  KEY itilcategories_id (itilcategories_id),
  KEY entities_id (entities_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- type: 1 Requerente, 2 Atribuído, 3 Observador
CREATE TABLE glpi_groups_tickets (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tickets_id INT UNSIGNED NOT NULL,
  groups_id INT UNSIGNED NOT NULL,
  type INT NOT NULL DEFAULT 2,
  KEY tickets_id (tickets_id),
  KEY groups_id (groups_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE glpi_tickets_users (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tickets_id INT UNSIGNED NOT NULL,
  users_id INT UNSIGNED NOT NULL,
  type INT NOT NULL DEFAULT 1,
  KEY tickets_id (tickets_id),
  KEY users_id (users_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Soluções. status: 1 Nenhum, 2 Aguardando aprovação, 3 Aceita, 4 Recusada (reabertura)
CREATE TABLE glpi_itilsolutions (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  itemtype VARCHAR(100) NOT NULL,
  items_id INT UNSIGNED NOT NULL,
  content TEXT,
  date_creation DATETIME,
  status INT NOT NULL DEFAULT 1,
  KEY item (itemtype, items_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
