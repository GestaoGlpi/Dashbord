# Painel Executivo GLPI · PontesTur

Aplicação web de acompanhamento do suporte técnico da PontesTur a partir do GLPI: indicadores de SLA,
painéis personalizáveis, pesquisa, comparação de períodos, consultas SQL somente leitura, fontes JSON
(PowerDash), detalhamento de chamados, exportações, relatórios agendados, alertas automáticos, gestão
de usuários, auditoria e Modo TV.

**Acesso restrito:** só e-mails do domínio configurado (padrão `@pontestur.com.br`) criam conta e
entram, e a conta só é ativada após a confirmação do e-mail. A primeira conta vira administradora; as
seguintes entram como visualizadoras (configurável). Detalhes em [AGENTS.md](AGENTS.md) e
[roadmap.md](roadmap.md).

## Testar com Docker (recomendado)

Requer Docker com Compose. Sobem estes serviços:

| Serviço                | O que é                                                                             | Endereço              |
| ---------------------- | ----------------------------------------------------------------------------------- | --------------------- |
| `app`                  | O painel (banco da aplicação no volume `app-data`)                                  | http://localhost:3080 |
| `glpi-db`              | MariaDB com tabelas do GLPI e ~3.000 chamados **fictícios** (com SLA e reaberturas) | `localhost:3307`      |
| `mailpit`              | Caixa de e-mail de teste: confirmação de conta, senha, relatórios e alertas         | http://localhost:8025 |
| `cron`                 | A cada 5 min: sincronização automática, relatórios agendados e alertas              | —                     |
| `adminer` _(opcional)_ | Tela web para olhar o banco fictício                                                | http://localhost:8080 |

```bash
docker compose up -d --build
```

Para incluir o Adminer (servidor `glpi-db`, usuário `painel_leitura`, senha `leitura123`, banco `glpi`):

```bash
docker compose --profile ferramentas up -d
```

**Roteiro de teste**

1. Abra http://localhost:3080, clique em **Criar conta** e use um e-mail `@pontestur.com.br`.
2. Abra o Mailpit (http://localhost:8025), abra o e-mail de confirmação e clique no link.
3. **Configurações → Conexão SQL direta**: Host `glpi-db`, Porta `3306`, Banco `glpi`,
   Usuário `painel_leitura`, Senha `leitura123` → **Salvar conexão**.
4. **Configurações → Indicadores direto do banco do GLPI** → **Carregar do banco agora**
   (opcional: ligue a atualização automática).
5. **Meus Painéis → Novo painel → Adicionar gráfico**: modelos prontos, SQL (veja
   `docker/consultas-exemplo.sql`) ou JSON (PowerDash).
6. **Configurações → Alertas**: crie um alerta com o e-mail `suporte@pontestur.com.br` e clique em
   **Testar**. A mensagem aparece no Mailpit.

Quem usou a versão anterior (dados salvos no navegador) pode ir em **Configurações → Backup e
migração → Trazer para o servidor** para não perder os painéis.

Para apagar tudo e recomeçar (banco fictício, contas e painéis):

```bash
docker compose down -v
```

O banco fictício é gerado na primeira subida, com datas relativas àquele dia.

> Ambiente **de teste local**: portas presas a `127.0.0.1` e senhas públicas no arquivo. Para uso real,
> troque `CRON_SECRET`, aponte `SMTP_*` para o servidor de e-mail da empresa, ajuste `APP_URL` e
> `ALLOWED_EMAIL_DOMAINS`, e publique atrás de HTTPS.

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

Cadastre as URLs uma vez em **Configurações → Fontes JSON** e use em **Adicionar gráfico → JSON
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
