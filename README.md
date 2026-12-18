# Painel Executivo GLPI · PontesTur

Aplicação web de acompanhamento do suporte técnico da PontesTur a partir dos chamados do GLPI:
indicadores de SLA (24 h), painéis personalizáveis, pesquisa, comparação de períodos, consultas SQL
somente leitura, detalhamento de chamados, exportações (CSV, Excel, PDF), envio de resumos
(Slack/Teams), agendamento de relatórios, gestão de usuários, auditoria e Modo TV.

> **Fase atual: sem banco de dados.** Contas, painéis e configurações ficam salvos **no navegador**
> (IndexedDB). A conexão SQL do GLPI e os dados lidos pelo serviço de agendamento ficam em arquivo
> privado do servidor (`.data/`). Toda a persistência passa por `src/lib/workspace.ts` e
> `src/lib/access.ts`, para que o banco seja integrado depois sem alterar as telas.
> Veja [AGENTS.md](AGENTS.md) e [roadmap.md](roadmap.md).

## Como rodar

Requer [Bun](https://bun.sh) (ou Node 22+ com npm).

```bash
bun install
```

```bash
bun run dev
```

Abra http://localhost:3000, crie a primeira conta (ela vira administradora) e explore com os
dados de exemplo (fictícios). Para dados reais, use **Configurações → Importação CSV** ou **API REST GLPI**.

| Comando           | Função                      |
| ----------------- | --------------------------- |
| `bun run dev`     | Servidor de desenvolvimento |
| `bun run build`   | Build de produção           |
| `bun run preview` | Pré-visualização do build   |
| `bun run test`    | Testes (Vitest)             |
| `bun run lint`    | ESLint                      |
| `bun run format`  | Prettier (altera arquivos)  |

Variáveis de ambiente: veja `.env.example`.

## Testar com Docker e um banco GLPI fictício

Requer Docker com Compose. O ambiente sobe três serviços:

| Serviço                | O que é                                                     | Endereço              |
| ---------------------- | ----------------------------------------------------------- | --------------------- |
| `app`                  | O painel em modo produção                                   | http://localhost:3000 |
| `glpi-db`              | MariaDB com tabelas do GLPI e ~3.000 chamados **fictícios** | `localhost:3307`      |
| `cron`                 | Chama o agendamento de relatórios a cada 5 min              | —                     |
| `adminer` _(opcional)_ | Tela web para olhar o banco                                 | http://localhost:8080 |

```bash
docker compose up -d --build
```

Para incluir o Adminer (login: servidor `glpi-db`, usuário `painel_leitura`, senha `leitura123`, banco `glpi`):

```bash
docker compose --profile ferramentas up -d
```

**Roteiro de teste**

1. Abra http://localhost:3080 e crie a primeira conta (vira administradora).
   A porta 3080 evita conflito com Metabase/Grafana, que usam a 3000. Para usar outra, defina
   `APP_PORT` antes do `docker compose up` (CMD: `set APP_PORT=4000`).
2. **Configurações → Importação CSV** → escolha `docker/dados-ficticios/chamados-ficticios.csv`.
   Isso alimenta os KPIs e os gráficos automáticos.
3. **Configurações → Conexão SQL direta** → Host `glpi-db`, Porta `3306`, Banco `glpi`,
   Usuário `painel_leitura`, Senha `leitura123` → **Testar conexão** → **Salvar conexão**.
4. **Meus Painéis → Novo painel → Adicionar gráfico → Consulta SQL Direta** e cole uma das
   consultas de `docker/consultas-exemplo.sql`.

O banco é gerado na primeira subida, com datas relativas àquele dia. Para recriá-lo do zero
(apaga o volume do banco e os dados do painel no servidor):

```bash
docker compose down -v
```

As contas, painéis e configurações ficam no navegador (fase sem banco da aplicação). Para recomeçar
do zero no painel, limpe os dados do site `localhost:3080` no navegador.

> Ambiente **somente para teste local**: as portas ficam presas a `127.0.0.1`, as senhas são públicas
> e `ALLOW_UNAUTHENTICATED_SERVER_FUNCTIONS=true` está ligado. Não use esta configuração em produção.

## Fontes JSON (PowerDash do GLPI)

Em **Adicionar gráfico → JSON (PowerDash)**, cole a URL de um gráfico do plugin PowerDash
(`…/plugins/powerdash/front/ajax/graphic.json.php?token=…`) e clique em **Carregar**.

- A busca é feita pelo servidor da aplicação e atualizada a cada 5 minutos.
- O resultado pode ser exibido como tabela, barras, linhas ou pizza; percentuais em texto ("19.86%") são lidos como números.
- Colunas com números de chamado (ex.: `tickets_pendentes`) viram **links para o GLPI**. A base do link é a
  URL configurada em Configurações ou, se não houver, o próprio endereço do JSON.
- Também aceita outros JSONs no formato `{ "data": [ ... ] }` ou uma lista de objetos.
- A URL contém o token de acesso do PowerDash: trate-a como senha.

## Destaques da interface

- Barra lateral recolhível, cabeçalho com filtros (período, equipe, cliente) e menu de exportação.
- KPIs com número animado, variação vs. período anterior e mini-tendência de 12 meses; clique abre os chamados.
- Clique em qualquer barra/fatia/ponto: **Ver chamados** ou **Filtrar painel por este item** (filtro cruzado com chips).
- Cartões de gráfico: arrastar e soltar para reordenar, troca rápida de tipo e largura, ampliar em tela cheia.
- Paleta de comandos com **Ctrl/⌘ + K** (navegação, exportações, período, equipes, tema, Modo TV).
- Tema claro/escuro, Modo TV com contagem regressiva, layout de impressão para PDF, responsivo.

## Tecnologias

TypeScript, React 19, TanStack Start/Router/Query, Vite, Tailwind CSS 4, Radix UI, Recharts,
Lucide, Zod, Sonner, ExcelJS, mysql2, Vitest + Testing Library.
