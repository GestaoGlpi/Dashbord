import {
  addLog,
  addReply,
  emptyHistory,
  LOG_FIELDS,
  sortHistory,
  type ApiHistory,
  type ApiRow,
} from "../glpi/api-history";

/** Resposta da API com o total de registros da lista. */
export interface Reply {
  json: any;
  total: number;
}
type GetPage = (path: string) => Promise<Reply>;

/** A partir daqui compensa ler as listas inteiras em vez de chamado por chamado. */
export const BULK_FROM = 200;
const PARALLEL = 4;
const LOG_PAGE = 1000;
/** As respostas vêm com o texto (que é descartado): páginas menores não estouram o tempo. */
const REPLY_PAGE = 250;
const RETRY_MS = 1000;

/** Executa em paralelo, no máximo PARALLEL de cada vez, mantendo a ordem dos resultados. */
async function pool<A, B>(items: A[], fn: (item: A) => Promise<B>): Promise<B[]> {
  const out: B[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** O GLPI derruba uma conexão de vez em quando: tenta de novo antes de desistir da leitura. */
export const retrying =
  (page: GetPage): GetPage =>
  async (path) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await page(path);
      } catch (e: any) {
        // só falha de conexão (traz a causa); recusas do GLPI não mudam ao repetir
        if (!e?.cause || attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, attempt * RETRY_MS));
      }
    }
  };

const rowsOf = (json: unknown): ApiRow[] => (Array.isArray(json) ? json : []);
const withRange = (path: string, start: number, size: number) =>
  `${path}${path.includes("?") ? "&" : "?"}range=${start}-${start + size - 1}`;

/** Só os campos usados: os textos das respostas não ficam na memória. */
const slimReply = (r: ApiRow): ApiRow => ({
  items_id: r.items_id,
  date: r.date,
  is_private: r.is_private,
  users_id: r.users_id,
});

/** Todas as páginas de uma lista pequena, uma depois da outra. */
async function readAll(page: GetPage, path: string, size: number): Promise<ApiRow[]> {
  const out: ApiRow[] = [];
  for (let start = 0; ; start += size) {
    const r = await page(withRange(path, start, size));
    const rows = rowsOf(r.json);
    out.push(...rows);
    if (!rows.length || start + size >= r.total) return out;
  }
}

const SORT = "sort=id&order=ASC";
const byId = (a: ApiRow, b: ApiRow) => Number(a.id) - Number(b.id);

/**
 * Histórico dos chamados pedidos (número → alteração a que corresponde). Muitos de uma vez: lê as
 * listas inteiras; poucos: um a um.
 */
export async function loadHistory(
  get: GetPage,
  wanted: Map<number, string | null>,
  names: Map<number, string>,
  onProgress: (loaded: number, total: number) => void,
): Promise<Map<number, ApiHistory>> {
  const page = retrying(get);
  const out = new Map<number, ApiHistory>();
  if (wanted.size >= BULK_FROM) {
    for (const [id, version] of wanted) out.set(id, emptyHistory(version));
    await readLists(page, out, names, onProgress);
  } else {
    let failure: unknown = null;
    await pool(Array.from(wanted), async ([id, version]) => {
      try {
        const [logs, replies] = await Promise.all([
          readAll(page, `/Ticket/${id}/Log`, LOG_PAGE),
          readAll(page, `/Ticket/${id}/ITILFollowup`, REPLY_PAGE),
        ]);
        const h = emptyHistory(version);
        for (const r of logs.sort(byId)) addLog(h, r, names);
        for (const r of replies) addReply(h, r);
        out.set(id, h);
      } catch (e) {
        // fica com o histórico anterior; a próxima atualização tenta de novo
        failure = e;
      }
    });
    if (!out.size && failure) throw failure;
  }
  for (const l of await readAll(page, `/Ticket_Ticket?${SORT}`, LOG_PAGE)) {
    const h = out.get(Number(l.tickets_id_1));
    if (h) h.linked = true;
  }
  for (const h of out.values()) sortHistory(h);
  return out;
}

async function readLists(
  page: GetPage,
  out: Map<number, ApiHistory>,
  names: Map<number, string>,
  onProgress: (loaded: number, total: number) => void,
) {
  const lists = [
    ...Object.values(LOG_FIELDS).map((field) => ({
      path: `/Log?${SORT}&searchText[itemtype]=^Ticket$&searchText[id_search_option]=^${field}$`,
      size: LOG_PAGE,
      keep: (r: ApiRow) => r,
      add: (h: ApiHistory, r: ApiRow) => addLog(h, r, names),
    })),
    {
      path: `/ITILFollowup?${SORT}&searchText[itemtype]=^Ticket$`,
      size: REPLY_PAGE,
      keep: slimReply,
      add: addReply,
    },
  ];
  const totals = await pool(lists, async (l) => (await page(withRange(l.path, 0, 1))).total);
  const pages = lists.flatMap((list, i) =>
    Array.from({ length: Math.ceil(totals[i] / list.size) }, (_, n) => ({ list, n })),
  );
  let done = 0;
  onProgress(0, pages.length);
  const parts = await pool(pages, async ({ list, n }) => {
    const { json } = await page(withRange(list.path, n * list.size, list.size));
    // só os chamados que estão no painel
    const rows = rowsOf(json)
      .filter((r) => out.has(Number(r.items_id)))
      .map(list.keep);
    onProgress(++done, pages.length);
    return rows;
  });
  parts.forEach((rows, i) => {
    for (const r of rows) pages[i].list.add(out.get(Number(r.items_id))!, r);
  });
}
