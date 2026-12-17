-- Usuário SOMENTE LEITURA usado pelo painel (gráficos de Consulta SQL).
CREATE USER IF NOT EXISTS 'painel_leitura'@'%' IDENTIFIED BY 'leitura123';
GRANT SELECT ON glpi.* TO 'painel_leitura'@'%';
FLUSH PRIVILEGES;
