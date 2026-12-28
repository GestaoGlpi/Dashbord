/**
 * Demonstração do painel com dados fictícios (veja demo/docker-compose.yml).
 * Liga o painel sem nenhuma alteração, uma fonte de chamados inventados no lugar do
 * PowerDash e, na primeira vez, prepara a conta e os painéis.
 */
import { spawn } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { tickets } from "./dados.mjs";

const EMAIL = "demo@pontestur.com.br";
const PASSWORD = "demo12345";
const APP = "http://127.0.0.1:3000";
const SOURCE = "http://127.0.0.1:8090/chamados.json";
const HOUR = 3_600_000;

// ---------------------------------------------------------------------------
// Fonte de chamados (faz o papel do PowerDash) e a página do "GLPI" de exemplo
// ---------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (t, id) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>Chamado de exemplo</title>
<body style="font:16px/1.6 system-ui,sans-serif;max-width:36rem;margin:12vh auto;padding:0 1.5rem;color:#14281b">
<h1 style="font-size:1.6rem;line-height:1.25">${t ? `#${esc(t.numero)} ${esc(t.titulo)}` : `Chamado ${esc(id)} não encontrado`}</h1>
${t ? `<p>${esc(t.cliente)}, com ${esc(t.tecnico)} (${esc(t.equipe)}).<br>Aberto em ${esc(t.abertura)}.</p>` : ""}
<p style="color:#5b6b5f">Esta é uma demonstração. No painel de verdade, este link abre o chamado no GLPI.</p></body></html>`;

createServer((req, res) => {
  const url = new URL(req.url, "http://demo");
  if (url.pathname === "/chamados.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ name: "Dados fictícios", data: tickets() }));
  }
  const id = url.searchParams.get("id") ?? "";
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(
    page(
      tickets().find((t) => t.numero === id),
      id,
    ),
  );
}).listen(8090);

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------
const app = spawn(
  process.execPath,
  "node_modules/srvx/bin/srvx.mjs serve --prod --entry dist/server/server.js --static ../client --host 0.0.0.0 --port 3000".split(
    " ",
  ),
  { stdio: "inherit" },
);
app.on("exit", (code) => process.exit(code ?? 1));
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => app.kill(s));

const runJobs = async () => {
  const r = await fetch(`${APP}/api/public/jobs/run`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  if (!r.ok) throw new Error(`tarefas responderam ${r.status}`);
};
for (let i = 0; ; i++) {
  try {
    await runJobs(); // a primeira chamada também cria o banco
    break;
  } catch (e) {
    if (i > 60) throw e;
    await sleep(500);
  }
}

const db = new DatabaseSync(`${process.env.DATA_DIR}/app.db`);
db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
if (!db.prepare("SELECT 1 FROM users").get()) await prepare();
console.log(
  `\n  Demonstração pronta: http://127.0.0.1:3090\n  E-mail: ${EMAIL}\n  Senha:  ${PASSWORD}\n`,
);
setInterval(() => runJobs().catch((e) => console.error(e.message)), 60_000);

async function prepare() {
  const now = Date.now();
  const iso = (t = now) => new Date(t).toISOString();
  const hash = (password) => {
    const salt = randomBytes(16);
    const key = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    return `scrypt$16384$${salt.toString("base64")}$${key.toString("base64")}`;
  };
  const user = db.prepare(
    "INSERT INTO users (id, email, name, password_hash, role, email_verified, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
  );
  const doc = db.prepare(
    "INSERT OR REPLACE INTO documents (key, data, updated_at) VALUES (?, ?, ?)",
  );
  const save = (key, data) => doc.run(key, JSON.stringify(data), iso());

  save("json_sources", {
    items: [{ id: "src_demo", name: "Dados fictícios", url: SOURCE, team: null }],
  });
  save("panels", JSON.parse(readFileSync(new URL("./paineis.json", import.meta.url), "utf8")));
  save("refresh_config", { intervalMin: 0, glpiBaseUrl: "http://127.0.0.1:3091" });
  db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)").run(
    "json_dataset",
    JSON.stringify({ sourceId: "src_demo", autoMinutes: 5 }),
    iso(),
  );
  await runJobs(); // carrega os chamados

  // algumas cobranças já feitas, para mostrar o histórico
  const charge = db.prepare(
    `INSERT INTO ticket_charges (ticket_id, created_at, actor_label, channel, technician, team)
     VALUES (?, ?, 'Demonstração', 'copy', ?, ?)`,
  );
  tickets(now)
    .filter(
      (t) =>
        !t.solucao &&
        t.status !== 4 &&
        Date.parse(`${t.abertura.replace(" ", "T")}-03:00`) < now - 30 * HOUR,
    )
    .slice(0, 3)
    .forEach((t, i) =>
      charge.run(Number(t.numero), iso(now - (i + 1) * 0.9 * HOUR), t.tecnico, t.equipe),
    );

  // a conta entra por último: com ela criada, a preparação terminou
  user.run(randomUUID(), EMAIL, "Demo", hash(PASSWORD), "admin", iso());
}
