# Decisões e regras de arquitetura

## Camadas

- `src/lib/glpi/*` — regras de negócio puras (SLA, métricas, widgets, query, comparação, CSV,
  agendamento, guarda SQL). Sem dependência de React; cobertas por testes em `__tests__/`.
- `src/lib/glpi/*.functions.ts` — funções de servidor (`createServerFn`): proxy da API GLPI,
  SQL somente leitura (mysql2), webhooks Slack/Teams e publicação de dados para o cron.
- `src/lib/server/*.server.ts` — código exclusivo do servidor (guarda de acesso, arquivo `.data/`, job de relatórios).
- `src/lib/workspace.ts` e `src/lib/access.ts` — **única porta de persistência e autenticação**.
- `src/components/dashboard/*` — telas; `src/components/ui/*` — biblioteca de controles.

## Fase sem banco (atual)

- Contas/sessão: locais no navegador (hash SHA-256 iterado). **Não é autenticação de produção.**
  Primeira conta = administrador; demais = sem acesso até liberação.
- Documentos compartilhados (`dataset`, `panels`, `panels_private`, `queries`, `comparison_charts`,
  `refresh_config`, `report_schedules`) e auditoria: IndexedDB (`src/lib/backend/kv.ts`).
- Funções de servidor só aceitam chamadas em desenvolvimento ou com
  `ALLOW_UNAUTHENTICATED_SERVER_FUNCTIONS=true` (não usar em ambiente público).
- Config SQL e fonte do cron: `.data/*.json` (fora do Git).

## Integração do banco (próxima fase)

1. Reimplementar `readDocument/writeDocument/deleteDocument/updateDocument/recordActivity/listActivity`
   em `workspace.ts` e as funções de conta em `access.ts`, mantendo as assinaturas.
2. Trocar `assertServerAccess` por verificação de sessão + papel (admin/visualizador).
3. Visualizadores devem executar apenas SQL salva em gráfico acessível (buscar a SQL no servidor pelo ID do gráfico).
4. Mover `.data/glpi-db.json`, `report-source.json` e `report-runs.json` para tabelas privadas.
5. Proteger dados com RLS — não apenas esconder botões.

## Regras de cálculo (não alterar sem revisar testes)

- SLA = solução em até 24 h; KPI usa solucionados como denominador. O relatório agendado usa todos.
- Reabertura só sobre histórico conhecido; sem histórico ⇒ "indisponível" (zero não prova ausência).
- Primeira resposta ausente/inválida em CSV/API ⇒ 30 min.
