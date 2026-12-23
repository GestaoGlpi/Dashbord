# Decisões e regras de arquitetura

## Camadas

- `src/lib/glpi/*` — regras de negócio puras (SLA, métricas, widgets, query, comparação, CSV,
  agendamento, alertas, variáveis SQL, fontes JSON, mapeamento GLPI). Sem React; testadas em `__tests__/`.
- `src/lib/*.functions.ts` e `src/lib/glpi/*.functions.ts` — funções de servidor (`createServerFn`).
  **Toda função com dados privados chama `requireUser()` ou `requireUser("admin")` na primeira linha.**
- `src/lib/server/*.server.ts` — código exclusivo do servidor: banco (`db.server.ts`), sessões e senhas
  (`auth.server.ts`), e-mail, conexão GLPI, sincronização, tarefas agendadas.
- `src/lib/access.ts` e `src/lib/workspace.ts` — fachadas usadas pelas telas.
- `src/components/dashboard/*` — telas; `src/components/ui/*` — biblioteca de controles.

## Acesso e segurança

- Sessão em cookie HttpOnly (`pt_session`, SameSite=Lax, Secure em HTTPS); sessões no banco (hash SHA-256 do token).
- Senhas com scrypt. Limite de tentativas em entrar/cadastrar/recuperar.
- Apenas e-mails de `ALLOWED_EMAIL_DOMAINS` (padrão `pontestur.com.br`) cadastram e entram — verificado
  também a cada requisição. Com SMTP configurado, a conta só ativa após confirmar o e-mail.
- Primeira conta = administrador; novas contas = `NEW_USERS_ROLE` (padrão visualizador).
- Visualizadores executam apenas SQL/JSON **salvos** em gráficos que podem ver (`findAccessibleWidget`);
  SQL livre e URLs livres só na prévia de administrador.
- Documentos restritos a administradores: `panels_private`, `report_schedules`, `json_sources`, `alert_rules`,
  `local_queries`. As chaves da API do GLPI ficam em `settings` e nunca voltam ao navegador.
- Consultas da Central rodam em processo separado, sem variáveis de ambiente, somente leitura, sobre
  `DATA_DIR/consulta.db` (sem contas nem chaves), com limite de tempo e de linhas (`local-db.server.ts`).
- Requisições que alteram dados com `Origin` de outro site são recusadas.

## Banco da aplicação

SQLite (`node:sqlite`) em `DATA_DIR/app.db`, com migrações em `db.server.ts`. Para trocar por
Postgres/MySQL, reimplementar as funções de `db.server.ts` e as consultas dos `*.functions.ts`.

## Regras de cálculo (não alterar sem revisar testes)

- SLA: prazo do GLPI (`time_to_resolve` → `dueAt`) quando existir; senão 24 h fixas. KPI usa
  solucionados como denominador; o relatório agendado usa todos.
- Sem chamados carregados, a lista fica vazia (não há dados fictícios).
- Reabertura (banco do GLPI): solução recusada (`glpi_itilsolutions.status = 4`) ou mais de uma solução.
  Sem histórico ⇒ "indisponível" (zero não prova ausência).
- Primeira resposta ausente/inválida ⇒ 30 min.
