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
| `cron`                 | A cada minuto: sincronização automática, relatórios agendados e alertas     | —                     |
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
3. Carregue os chamados em **Configurações → Dados**, por uma das origens abaixo. Sem acesso ao banco,
   use **Chamados pelo PowerDash** (veja "De onde vêm os chamados").
   Com acesso, em **Conexão SQL direta** informe o banco do GLPI (MySQL/MariaDB) com um usuário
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

> Ambiente local: portas presas a `127.0.0.1`. Para uso real, troque `CRON_SECRET`, preencha
> **Configurações → Avisos → Envio de e-mail**, ajuste `APP_URL` e `ALLOWED_EMAIL_DOMAINS`, e publique atrás
> de HTTPS.

## De onde vêm os chamados

Em **Configurações → Dados**. Todas alimentam a Visão geral, as Cobranças, os técnicos e as Consultas:

| Origem                  | O que precisa                                                 | Atualização automática |
| ----------------------- | ------------------------------------------------------------- | ---------------------- |
| Chamados pelo PowerDash | um gráfico no PowerDash com a query do botão **Copiar query** | sim, pelo servidor     |
| API REST do GLPI        | URL, App-Token e token de um usuário                          | sim, pelo servidor     |
| Banco do GLPI           | usuário somente leitura no MySQL/MariaDB                      | sim, pelo servidor     |
| CSV                     | arquivo exportado do GLPI                                     | não                    |

- Vale a última origem carregada; a atualização automática mantém essa origem.
- Se uma carga falhar, vier vazia ou incompleta, os chamados anteriores continuam na tela e o motivo
  aparece em Configurações. Na API, a carga completa automática também é recusada se trouxer mais de
  20% de chamados a menos; se a queda for esperada, use **Carregar chamados**.
- As chaves da API ficam só no servidor e não voltam para o navegador. Na API, o servidor busca o que
  mudou e faz uma carga completa por dia.
- O link do PowerDash funciona como uma senha: quem o tiver vê os chamados.

## Consultas

A aba **Consultas** (administradores) roda SQL de leitura sobre uma cópia local dos chamados
(`DATA_DIR/consulta.db`, SQLite), então não pesa no GLPI. Parta de um modelo, salve e use
**Adicionar ao painel**; o gráfico acompanha a consulta quando ela muda.

- `chamados_filtrados`: período e filtros do topo. `chamados_anterior`: mesmos filtros, período anterior.
  As duas têm a versão `_sem_categoria`, que ignora só o filtro de categoria.
- Meses alternados (ex.: setembro e novembro): as tabelas acima trazem só os meses escolhidos, e o
  período anterior é a mesma quantidade de meses antes do primeiro (julho e agosto).
- Período em andamento: o anterior vai só até o mesmo dia. Em 12/01, janeiro é comparado com 01 a 12/12.
- `chamados_sem_periodo`: filtros do topo, menos o período. `chamados`: todos.
- `clientes_filtrados`, `clientes_anterior` e `clientes_sem_periodo`: as mesmas, para análises de clientes.
  Pela API do GLPI, somam os chamados sem técnico da lista e tiram a própria empresa
  (`ALLOWED_EMAIL_DOMAINS`). Sem técnico, só contam os de clientes que já foram atendidos: os outros
  remetentes são avisos automáticos e propaganda.
- `transferencias`: trocas de equipe e técnico. `cobrancas`: cobranças registradas.
- Colunas extras da query do PowerDash também aparecem.
- `comparar`, `comparar_tempo`, `comparar_pct` e `tendencia` recebem `(antes, agora)`; `duracao(segundos)`
  formata um tempo. Sem período anterior, mostram só o valor atual.
- Limites: 15 segundos e 5.000 linhas por consulta. A cópia não tem contas, senhas nem chaves.

## Painéis prontos

Em **Meus Painéis → Novo painel → Escolher um painel pronto**: Equipes e técnicos, Categorias, SLA e
eficiência, Clientes, Evolução e backlog. As consultas ficam em `src/lib/glpi/ready-panels.ts` e
aparecem também na aba Consultas, de onde dá para salvar uma cópia e alterar.

- **Histórico**: tempo em Pendente, "na nossa mão", respostas e transferências dependem da query
  completa do botão **Copiar query** (`glpi_logs`, validada no GLPI 11). Sem ela, o gráfico avisa
  "Faltam dados na origem".
- **Histórico pela API do GLPI**: vem na carga completa. A primeira leva alguns minutos; depois, só os
  chamados alterados são relidos. O usuário da API precisa poder ler os registros (Logs) e as
  respostas. Os textos das respostas não são guardados.
- **Chamados sem técnico** (API do GLPI): ficam fora do painel e entram quando alguém é atribuído. A
  exceção é o painel Clientes, que conta também esses.
- **Top 20 clientes**: os 20 com mais chamados no período do topo. É a mesma lista nos três quadros.
- **Regra de tempo** (Configurações → Dados): igual às queries do PowerDash (padrão; desconta cerca de
  7 horas de todo chamado), sem sábados e domingos exatos, ou horas corridas. Sem sábados e domingos,
  o "na nossa mão" também desconta a espera em Pendente sem os fins de semana. Chamados guardados por
  uma versão anterior passam a seguir essa conta na próxima carga pelo PowerDash.
- **Categoria**: nome completo, como no GLPI (`Sistemas > Cadastro > Usuário`). Só a última parte
  juntaria categorias diferentes.
- **Cliente**: entidade (padrão), localização ou requerente, na carga pelo PowerDash; entidade,
  solicitante ou empresa do solicitante, na carga pela API do GLPI. O nome da empresa sai do final do
  e-mail (`hotelsol.com.br` vira Hotelsol) e pode ser corrigido em Configurações → Dados.
- **Técnicos e equipes** (API do GLPI): lista opcional em Configurações → Dados. Só quem está nela
  aparece no painel, sempre na equipe definida; os demais chamados e trocas ficam de fora.
- **Primeiro contato**: solucionado com até uma resposta pública, sem reabertura nem troca de equipe.
- **Triagem e Outros**: passar por essas equipes é só encaminhamento e não conta como transferência
  (`ROUTING_TEAMS`, em `src/lib/glpi/ticket-history.ts`).
- **Regra visível**: cada gráfico com tempos diz, no rodapé, como eles foram contados. Visão geral,
  Pesquisa, Comparar e a página do técnico usam horas corridas.
- **SLA**: prazo do GLPI ou, sem prazo, 24 horas. Atrasos são sempre em horas corridas. Por equipe e
  técnico há dois percentuais: `dentro_do_sla`, sobre todos os chamados, e `sla_dos_solucionados`, só
  sobre os solucionados (a mesma conta da Visão geral).
- **Top 10 categorias**: a parte do total considera todos os filtros, menos o de categoria.
- Backlog, carga, evolução mensal, últimos 7 dias e Top 20 (abertos e solucionados) não dependem do
  período; os demais filtros valem.

## Visão geral, filtros e tabelas

- **Visão geral** (tela inicial): quatro indicadores principais, chamados que precisam de ação e
  carga por técnico/equipe. Depende dos chamados carregados; sem eles, o painel abre em Meus Painéis.
- **Pesquisa**: aceita várias palavras em qualquer ordem, com ou sem acento, e o número com ou sem `#`.
  O número exato aparece mesmo fora dos filtros do topo; nas outras buscas, a tela diz quantos ficaram
  de fora e oferece mostrar todos. O "Buscar…" do topo (Ctrl K) também procura chamados.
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

## Clientes prioritários (Top 5)

Em **Configurações → Avisos**. Chamado aberto por um deles já entra como **Urgente**, no topo da Visão
geral e das Cobranças, com prazo próprio (4 horas corridas, ajustável).

- **Quem são**: os 5 com mais chamados nos últimos 90 dias (padrão) ou escolhidos à mão. No automático,
  com 5 clientes ou menos nada é marcado, porque todos os chamados virariam urgentes. O botão
  **Tirar** deixa um cliente fora da escolha (ex.: a própria empresa) e o seguinte assume o lugar.
- **Aviso**: na tela, quando a atualização traz o chamado, e por Teams, Slack ou e-mail com o alerta
  "Cliente prioritário abriu chamado". O atraso é o da
  atualização automática (de 1 a 60 minutos, em Dados) mais até 1 minuto.
- Não muda o SLA, os indicadores nem a prioridade no GLPI. Pendente aparece em amarelo.
- Regra em `src/lib/glpi/priority-clients.ts`; configuração no documento `priority_clients`.

## Cobrança de chamados e atualização automática

- **Cobranças** (menu): chamados em aberto sem atualização, sem primeira resposta ou com SLA em
  risco/estourado. Permite cobrar um chamado ou todos de um técnico (copiar, e-mail, Slack ou Teams).
  Limites, modelos e canais ficam em Configurações → Avisos. Usa os chamados carregados no painel
  (banco do GLPI, API ou CSV), não as fontes JSON; o CSV não informa a última atualização.
- **Slack**: em Configurações → Avisos → Canais de cobrança, cole o link de um _Incoming Webhook_
  (api.slack.com/apps) e clique em Testar. Com o ID de membro de cada técnico, a cobrança o menciona.
  O Teams é um canal à parte; os dois podem ficar ativos.
- **Sincronizar** (cabeçalho): manual ou automático — desligado, 30s, 1, 5 (padrão) ou 15 min, por
  navegador. Pausa com a aba em segundo
  plano e, em caso de falha, mantém os últimos dados
  e tenta de novo no próximo ciclo. A hora mostrada é a da carga do GLPI ("Dados do GLPI de 14:05");
  passados 15 minutos sem carga nova, o aviso fica amarelo, também na TV e no celular.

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
comparado com o mês anterior (o mês em andamento, só até o mesmo dia); outros intervalos, com o mesmo
número de dias anteriores.

## Demonstração com dados fictícios

Fica na pasta `demo/`, separada do painel real: outra porta, outra conta e nenhum dado em comum.

```bash
docker compose -f demo/docker-compose.yml up -d --build
```

Abra http://127.0.0.1:3090 e entre com `demo@pontestur.com.br` / `demo12345`. Use `127.0.0.1`, não
`localhost`, para o login não encerrar o do painel real. Para desligar e apagar a demonstração:

```bash
docker compose -f demo/docker-compose.yml down
```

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

| Variável                                                                       | Padrão                  | Função                                                                                                    |
| ------------------------------------------------------------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `ALLOWED_EMAIL_DOMAINS`                                                        | `pontestur.com.br`      | Domínios que podem criar conta e entrar (vírgula separa vários)                                           |
| `NEW_USERS_ROLE`                                                               | `viewer`                | Papel de novas contas: `viewer` ou `none` (aguardar liberação)                                            |
| `APP_URL`                                                                      | `http://localhost:3080` | Endereço usado nos links enviados por e-mail                                                              |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | —                       | Envio de e-mail quando não há conta salva na tela. Com e-mail ativo, a confirmação de conta é obrigatória |
| `CRON_SECRET`                                                                  | —                       | Credencial de `POST /api/public/jobs/run`                                                                 |
| `TRUST_PROXY`                                                                  | `false`                 | `true` só com um proxy reverso na frente (usa o IP que ele informa no limite de tentativas)               |
| `DATA_DIR`                                                                     | `.data`                 | Pasta do banco da aplicação (`app.db`)                                                                    |

Modelo completo em `.env.example`.

## Segurança

- **Respostas do servidor** levam política de conteúdo (CSP), bloqueio de molduras e outras proteções,
  definidas em `src/start.ts`. Ao usar um endereço externo novo no navegador (fonte, imagem, script),
  inclua-o ali; buscas de dados passam pelo servidor e não precisam disso.
- **Chamadas de outros sites** às funções do servidor são recusadas.
- **Entrada:** até 8 tentativas por conta e endereço e 30 por conta a cada 15 minutos.
- **Fontes JSON:** o endereço com o token não é enviado a quem só visualiza.
- **CSV do menu do topo:** baixa a lista da tela aberta (Pesquisa, Cobranças, Usuários e Atividades),
  com os filtros dela. O de Atividades leva só a página exibida.
- **CSV:** textos iniciados por `=`, `+`, `-` ou `@` saem com `'` na frente, para o Excel não os ler
  como fórmula.
- **Antes de abrir o painel na rede:** defina `CRON_SECRET` com um valor próprio e use HTTPS.

## Variáveis de filtro em SQL e JSON

Consultas SQL e URLs JSON podem usar `{inicio}`, `{fim}`, `{equipe}`, `{tecnico}`, `{categoria}`,
`{cliente}`, `{prioridade}`, `{tipo}` e `{localizacao}`, que recebem os filtros do topo do painel. Na SQL, sem aspas:

```sql
WHERE t.date BETWEEN {inicio} AND {fim}
  AND ({equipe} IS NULL OR g.name = {equipe})
```

Com meses alternados, `{inicio}` e `{fim}` vão do primeiro ao último mês escolhido, incluindo os do meio.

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
