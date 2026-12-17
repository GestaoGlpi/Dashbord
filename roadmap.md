# Roadmap

## Entregue (fase 1 — sem banco)

- [x] Painel com abas Meus Painéis, Pesquisa, Comparar, Configurações, Usuários, Atividades
- [x] Indicadores e regras de SLA, reabertura, períodos e comparação
- [x] Painéis personalizados (público/privado), assistente de métricas, 7 modelos, SQL direta
- [x] Detalhamento de chamados (CSV/Excel/link GLPI), filtro cruzado, arrastar e soltar, paleta de comandos
- [x] Importação CSV, sincronização API REST GLPI (completa e incremental)
- [x] Exportações Excel/CSV/PDF, envio Slack/Teams, agendamentos + endpoint de cron
- [x] Modo TV, tema claro/escuro, impressão, responsivo
- [x] Testes de regras (69)

## Pendente

- [ ] Banco de dados e autenticação no servidor (ver AGENTS.md)
- [ ] Envio de e-mail automático (domínio de envio)
- [ ] Serviço externo chamando `POST /api/public/jobs/reports` a cada 5 min
- [ ] Validação com GLPI real (API e SQL) no ambiente publicado
