# Painel Executivo GLPI · PontesTur

Aplicação web de acompanhamento do suporte técnico da PontesTur a partir do GLPI: indicadores de SLA,
painéis personalizáveis, pesquisa, comparação de períodos, consultas SQL somente leitura, fontes JSON
(PowerDash), detalhamento de chamados, exportações, relatórios agendados, alertas automáticos, gestão
de usuários, auditoria e Modo TV.

**Acesso restrito:** só e-mails do domínio configurado (padrão `@pontestur.com.br`) criam conta e
entram, e a conta só é ativada após a confirmação do e-mail. A primeira conta vira administradora; as
seguintes entram como visualizadoras (configurável). Detalhes em [AGENTS.md](AGENTS.md) e
[roadmap.md](roadmap.md).

## Rodar com Docker (recomendado)

Requer Docker com Compose. Sobem estes serviços:

| Serviço                | O que é                                                                     | Endereço              |
| ---------------------- | --------------------------------------------------------------------------- | --------------------- |
| `app`                  | O painel (banco da aplicação no volume `app-data`)                          | http://localhost:3080 |
| `mailpit`              | Caixa de e-mail de teste: confirmação de conta, senha, relatórios e alertas | http://localhost:8025 |
| `cron`                 | A cada 5 min: sincronização automática, relatórios agendados e alertas      | —                     |
| `adminer` _(opcional)_ | Tela web para consultar bancos MySQL/MariaDB                                | http://localhost:8081 |

```bash
docker compose up -d --build
```

Para incluir o Adminer:

```bash
docker compose --profile ferramentas up -d
```

**Primeiros passos**

1. Abra http://localhost:3080, clique em **Criar conta** e use um e-mail `@pontestur.com.br`.
2. Abra o Mailpit (http://localhost:8025) e clique no link do e-mail de confirmação.
3. **Configurações → Dados → Conexão SQL direta**: informe o banco do GLPI (MySQL/MariaDB) com um usuário
   somente leitura. Para um banco que roda no **seu computador** (inclusive em outro contêiner com a
   porta publicada), use o host `host.docker.internal`.
4. **Configurações → Dados → Indicadores direto do banco do GLPI** → **Carregar do banco agora**
   (opcional: ligue a atualização automática).
5. **Meus Painéis → Novo painel → Adicionar gráfico**: modelos prontos, SQL (veja
   `docker/consultas-exemplo.sql`) ou JSON (PowerDash).

Sem chamados carregados, os indicadores ficam vazios: o painel não usa dados fictícios.

Para recomeçar do zero (apaga contas, painéis e configurações):

```bash
docker compose down -v
```

> Ambiente local: portas presas a `127.0.0.1`. Para uso real, troque `CRON_SECRET`, aponte `SMTP_*`
> para o servidor de e-mail da empresa, ajuste `APP_URL` e `ALLOWED_EMAIL_DOMAINS`, e publique atrás
> de HTTPS.

## Visão geral, filtros e tabelas

- **Visão geral** (tela inicial): quatro indicadores principais, chamados que precisam de ação e
  carga por técnico/equipe. Depende dos chamados carregados; sem eles, o painel abre em Meus Painéis.
- **Filtros**: a mesma barra (período, equipe, técnico, categoria e cliente) vale em todas as abas de
  análise e fica guardada neste navegador, por usuário. Em Cobranças e Comparar o período não se
  aplica. Fontes JSON são recortadas quando têm a coluna; consultas SQL, quando usam as variáveis
  `{inicio}`, `{fim}`, `{equipe}`, `{tecnico}`, `{categoria}` e `{cliente}`.
- **Tabelas**: clique no cabeçalho para ordenar. Colunas "anterior x atual" (`42x15`) mostram o valor
  atual, a variação e o anterior em uma só célula.

## Técnicos, seções, visões e configurações

- **Página por técnico**: clique no nome (Visão geral, Cobranças, Pesquisa, detalhes ou tabelas JSON)
  para ver indicadores contra a equipe, chamados a cobrar, volume por mês e histórico de cobranças.
  Só para técnicos com chamados carregados.
- **Seções do painel**: menu "…" do painel → Adicionar seção. Agrupam os gráficos, recolhem e se
  movem em bloco. São um item `kind: "section"` na lista de gráficos (`src/lib/glpi/sections.ts`).
- **Visões**: botão à direita dos filtros. Guardam aba, painel e filtros no servidor; cada pessoa tem
  as suas e administradores podem compartilhar com todos. Não entram no backup.
- **Configurações**: Dados, Painel, Avisos e Sistema.

## Cobrança de chamados e atualização automática

- **Cobranças** (menu): chamados em aberto sem atualização, sem primeira resposta ou com SLA em
  risco/estourado. Permite cobrar um chamado ou todos de um técnico (copiar, e-mail ou Teams/Slack).
  Limites, modelos e canal ficam em Configurações → Avisos. Usa os chamados carregados no painel
  (banco do GLPI, API ou CSV), não as fontes JSON; o CSV não informa a última atualização.
- **Sincronizar** (cabeçalho): manual ou automático — desligado, 30s, 1, 5 (padrão) ou 15 min, por
  navegador. Pausa com a aba em segundo
  plano e, em caso de falha, mantém os últimos dados
  (com o aviso "Dados anteriores") e tenta de novo no próximo ciclo.

## Consultas do PowerDash que seguem os filtros do painel

Para que um JSON do PowerDash acompanhe o período e a equipe escolhidos no topo, a consulta deve
trazer **uma linha por chamado**, sem agregar nem comparar dentro do SQL. Quem agrupa, calcula
médias e compara com o período anterior é o painel.

- `data`: data do chamado (`t.date`). É por ela que o período é recortado.
- `equipa` ou `equipe`: nome do grupo. É por ela que a equipe é filtrada.
- `chamado_id`: número do chamado (contado sem repetir).
- Colunas `seg_…` (em segundos) viram médias no formato "0d 6h 58m x 3d 19h 43m"; o nome exibido é o da coluna sem `seg_` (ex.: `seg_resp_media` → `resp_media`, com `variacao_resp_media_pct`).
- Demais colunas de texto (ex.: `tecnico`) viram agrupamento.

Também funciona com um resumo **por técnico e por dia** (sem listar chamados): coluna `dia`,
`chamados` (quantidade) e colunas `soma_seg_…` com a soma dos tempos em segundos. O painel soma os
dias do período e divide pela quantidade para obter a média (ex.: `soma_seg_resp_media` →
`resp_media` e `variacao_resp_media_pct`).

No gráfico, marque **Tabela comparativa → Agrupar e comparar com o período anterior**. Para um
quadrado do resumo, use **Contar linhas** com **Período anterior automático**. Mês inteiro é
comparado com o mês anterior; outros intervalos, com o mesmo número de dias anteriores.

## Rodar no GitHub Codespaces

O repositório tem configuração pronta (`.devcontainer/`): Node 22, Bun e Docker.

1. No GitHub, abra o repositório → **Code → Codespaces → Create codespace on main** e aguarde
   a instalação terminar (o terminal mostra o `bun install`).
2. No terminal do Codespace:
   ```bash
   bun run dev
   ```
3. Abra a aba **Portas (Ports)**, clique no endereço da porta **3000** e crie a conta com um e-mail
   `@pontestur.com.br` (sem SMTP no Codespace, a confirmação de e-mail fica desligada).

O Codespace roda na nuvem do GitHub: ele não alcança o banco do GLPI que está só na rede da
empresa ou no seu computador. Fontes JSON públicas (como o PowerDash) funcionam normalmente.

## Configuração (variáveis de ambiente)

| Variável                                                                       | Padrão                  | Função                                                           |
| ------------------------------------------------------------------------------ | ----------------------- | ---------------------------------------------------------------- |
| `ALLOWED_EMAIL_DOMAINS`                                                        | `pontestur.com.br`      | Domínios que podem criar conta e entrar (vírgula separa vários)  |
| `NEW_USERS_ROLE`                                                               | `viewer`                | Papel de novas contas: `viewer` ou `none` (aguardar liberação)   |
| `APP_URL`                                                                      | `http://localhost:3080` | Endereço usado nos links enviados por e-mail                     |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | —                       | Envio de e-mail. Com SMTP, a confirmação de e-mail é obrigatória |
| `CRON_SECRET`                                                                  | —                       | Credencial de `POST /api/public/jobs/run`                        |
| `DATA_DIR`                                                                     | `.data`                 | Pasta do banco da aplicação (`app.db`)                           |

Modelo completo em `.env.example`.

## Variáveis de filtro em SQL e JSON

Consultas SQL e URLs JSON podem usar `{inicio}`, `{fim}`, `{equipe}` e `{cliente}`, que recebem o
período, a equipe e o cliente escolhidos no topo do painel. Na SQL, sem aspas:

```sql
WHERE t.date BETWEEN {inicio} AND {fim}
  AND ({equipe} IS NULL OR g.name = {equipe})
```

Os valores vão como parâmetros do driver (não são colados no texto da consulta), o que impede injeção de SQL.

## Fontes JSON (PowerDash do GLPI)

Cadastre as URLs uma vez em **Configurações → Dados → Fontes JSON** e use em **Adicionar gráfico → JSON
(PowerDash)**. Ao selecionar várias fontes de mesmo formato (ex.: um JSON por técnico), o gráfico as
combina lado a lado.

- As URLs (com o token) ficam no servidor; visualizadores recebem só os dados.
- A busca é feita pelo servidor da aplicação e atualizada a cada 5 minutos.
- Percentuais em texto ("19.86%") são lidos como números.
- Colunas com números de chamado (ex.: `tickets_pendentes`) viram **links para o GLPI**.

## Desenvolvimento

Requer [Bun](https://bun.sh) e Node 22.13 ou superior.

```bash
bun install
```

```bash
bun run dev
```

Abra http://localhost:3000. Sem SMTP configurado, a confirmação de e-mail fica desligada.

| Comando          | Função                              |
| ---------------- | ----------------------------------- |
| `bun run dev`    | Servidor de desenvolvimento         |
| `bun run build`  | Build de produção                   |
| `bun run start`  | Servidor de produção (após o build) |
| `bun run test`   | Testes (Vitest)                     |
| `bun run lint`   | ESLint                              |
| `bun run format` | Prettier (altera arquivos)          |

## Tecnologias

TypeScript, React 19, TanStack Start/Router/Query, Vite, Tailwind CSS 4, Radix UI, Recharts, Lucide,
Zod, Sonner, ExcelJS, mysql2, SQLite (`node:sqlite`), Nodemailer, Vitest + Testing Library.
