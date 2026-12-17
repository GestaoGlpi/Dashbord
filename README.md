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
