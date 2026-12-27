# Roadmap

## Entregue

- [x] Painéis, pesquisa, comparação, detalhamento, exportações, Modo TV, tema claro/escuro
- [x] Banco da aplicação (SQLite) e login no servidor, restrito ao domínio `@pontestur.com.br`
- [x] Confirmação de e-mail e recuperação de senha por e-mail; link de redefinição pelo administrador
- [x] Backup (exportar/importar) e migração dos dados antigos do navegador
- [x] Indicadores direto do banco do GLPI, com sincronização automática no servidor
- [x] Reaberturas reais (soluções recusadas) e prazo do SLA do próprio GLPI
- [x] Variáveis de filtro (`{inicio}`, `{fim}`, `{equipe}`, `{cliente}`) em SQL e JSON
- [x] Relatórios agendados por e-mail (SMTP) e webhook
- [x] Alertas automáticos (SLA estourado, chamado antigo, fila acima do limite) por Teams/Slack/e-mail
- [x] Biblioteca de fontes JSON (PowerDash) com combinação de fontes e links de chamados
- [x] Chamados pelo PowerDash e pela API do GLPI, com atualização pelo servidor
- [x] 22 análises em cinco painéis prontos, com histórico (Pendente, transferências) e mapa de calor
- [x] Clientes prioritários (Top 5): chamado urgente, prazo próprio e aviso automático
- [x] Central de consultas sobre a cópia local; filtros de prioridade, tipo e localização

## Próximos passos sugeridos

- [ ] Validar com o GLPI real (banco e API) e o SMTP da empresa
- [x] Remoção dos dados fictícios (painel e Docker)
- [ ] Pela API: reaberturas, transferências, tempo em cada status e satisfação (depende das chaves)
- [ ] Publicar atrás de HTTPS na rede interna
- [ ] Login único com a conta Microsoft/Google da empresa (SSO)
