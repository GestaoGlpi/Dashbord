/**
 * Chamados fictícios da demonstração: pessoas, clientes e números inventados.
 * Cada dia é sorteado sempre do mesmo jeito, então recarregar não muda o passado;
 * com o passar das horas, chamados novos aparecem e os abertos são resolvidos.
 */
const H = 3_600_000;
const DAY = 24 * H;
/** Horário de Brasília. */
const TZ = -3 * H;
const BASE = Date.UTC(2025, 0, 1) - TZ;
const DAYS = 400;
const MAX_PER_DAY = 40;

const TEAMS = {
  Sistemas: {
    id: 1,
    techs: [
      ["Marina", "Alencar", 0.85],
      ["Otávio", "Brandão", 1.1],
      ["Lívia", "Sampaio", 1],
    ],
  },
  Infraestrutura: {
    id: 2,
    techs: [
      ["Caio", "Monteiro", 0.9],
      ["Renata", "Queiroz", 1],
      ["Diego", "Farias", 1.3],
    ],
  },
  Inovação: {
    id: 3,
    techs: [
      ["Helena", "Prado", 0.95],
      ["Igor", "Teles", 1.15],
    ],
  },
};
const TECHS = Object.entries(TEAMS).flatMap(([team, t]) =>
  t.techs.map(([first, last, pace], i) => ({ team, first, last, pace, id: t.id * 10 + i })),
);

/** Categoria, equipe, peso, horas típicas de solução e títulos. */
const CATEGORIES = [
  [
    "ERP > Financeiro",
    "Sistemas",
    11,
    7,
    [
      "Nota fiscal não é emitida",
      "Boleto com valor divergente",
      "Fechamento do caixa não conclui",
      "Relatório financeiro sem dados",
    ],
  ],
  [
    "ERP > Reservas",
    "Sistemas",
    14,
    5,
    [
      "Reserva não aparece no sistema",
      "Tarifa errada na reserva",
      "Voucher não é gerado",
      "Reserva duplicada",
    ],
  ],
  [
    "Cadastro > Usuário",
    "Sistemas",
    12,
    2.5,
    [
      "Criar acesso para colaborador",
      "Redefinir senha",
      "Usuário bloqueado",
      "Alterar permissões de acesso",
    ],
  ],
  [
    "Integração com parceiros",
    "Sistemas",
    6,
    13,
    [
      "Integração com operadora parou",
      "Disponibilidade não atualiza",
      "Erro ao receber pedido do parceiro",
    ],
  ],
  [
    "Rede > Internet",
    "Infraestrutura",
    9,
    4,
    ["Internet lenta na recepção", "Sem conexão com a internet", "Wi-Fi dos hóspedes fora do ar"],
  ],
  ["Rede > VPN", "Infraestrutura", 6, 3, ["VPN não conecta", "VPN cai a cada poucos minutos"]],
  [
    "Hardware > Impressora",
    "Infraestrutura",
    9,
    6,
    ["Impressora não imprime", "Trocar toner da impressora", "Impressora offline"],
  ],
  [
    "Hardware > Computador",
    "Infraestrutura",
    8,
    10,
    ["Computador não liga", "Computador muito lento", "Trocar teclado e mouse"],
  ],
  ["Telefonia", "Infraestrutura", 5, 6, ["Ramal sem linha", "Chamadas caindo no atendimento"]],
  [
    "E-mail",
    "Infraestrutura",
    7,
    3,
    ["Não recebe e-mails", "Caixa de e-mail cheia", "Configurar e-mail no celular"],
  ],
  [
    "Site e aplicativo",
    "Inovação",
    6,
    14,
    ["Formulário do site com erro", "Aplicativo fecha ao abrir", "Atualizar página de pacotes"],
  ],
  [
    "Relatórios e BI",
    "Inovação",
    4,
    16,
    ["Novo indicador no relatório", "Dados desatualizados no BI"],
  ],
  [
    "Automação",
    "Inovação",
    3,
    20,
    ["Automatizar envio de confirmação", "Robô de conferência parou"],
  ],
];

const CLIENTS = [
  "Hotel Mirante Azul",
  "Pousada Vale Sereno",
  "Agência Rota Certa",
  "Resort Costa Dourada",
  "Hotel Jardim das Águas",
  "Viagens Horizonte",
  "Pousada Pedra Alta",
  "Hotel Estação Central",
  "Turismo Bons Ventos",
  "Hotel Serra Clara",
  "Agência Mundo Leve",
  "Pousada Recanto do Sol",
  "Receptivo Ilha Verde",
  "Hotel Porto Antigo",
  "Viagens Três Rios",
  "Hotel Praça Nova",
  "Agência Passo Livre",
  "Pousada Canto da Mata",
  "Hotel Lago Norte",
  "Turismo Caminho Real",
  "Resort Baía Mansa",
  "Hotel Vila Imperial",
  "Agência Ponto de Partida",
  "Pousada Luz do Farol",
];
const PEOPLE = [
  "Paula Neves",
  "André Couto",
  "Sílvia Ramos",
  "Jonas Pires",
  "Beatriz Luz",
  "Márcio Leal",
  "Tânia Rocha",
  "Rui Campos",
];
const PLACES = ["Matriz", "Filial Sul", "Filial Litoral", "Remoto"];
/** Procura por hora do dia (0h a 23h). */
const HOURS = [0, 0, 0, 0, 0, 0, 1, 5, 18, 27, 25, 18, 9, 14, 24, 21, 17, 9, 3, 2, 1, 1, 0, 0];

/** Sorteio com semente (mulberry32): mesma semente, mesmos números. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
function weighted(r, weights) {
  let x = r() * weights.reduce((s, w) => s + w, 0);
  return Math.max(
    0,
    weights.findIndex((w) => (x -= w) < 0),
  );
}
/** Valor em torno da mediana, com alguns bem maiores. */
const spread = (r, median, sigma) =>
  median * Math.exp(sigma * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()));

const local = (t) => new Date(t + TZ);
/** Empurra para o próximo horário de expediente (8h às 19h, segunda a sexta). */
function working(t) {
  for (;;) {
    const d = local(t);
    const start = t - ((t + TZ) % DAY) + 8 * H;
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || d.getUTCHours() >= 19)
      t = start + DAY + (t % (2 * H));
    else return d.getUTCHours() < 8 ? start + (t % (2 * H)) : t;
  }
}

const date = (t) => local(t).toISOString().slice(0, 19).replace("T", " ");
const stamp = (t) => date(t).replace(/\D/g, "").slice(2);

function ticket(day, i, r, now, season) {
  const opened = BASE + day * DAY + weighted(r, HOURS) * H + Math.floor(r() * H);
  if (opened > now) return null; // ainda não foi aberto
  const [category, team, , hours, titles] =
    CATEGORIES[
      weighted(
        r,
        CATEGORIES.map((c) => c[2]),
      )
    ];
  const mates = TECHS.filter((t) => t.team === team);
  const tech =
    mates[
      weighted(
        r,
        mates.map((t) => 1 / t.pace),
      )
    ];
  const priority = [2, 3, 4, 5][weighted(r, [22, 50, 21, 7])];
  const type = category.startsWith("Cadastro") || r() < 0.3 ? 2 : 1;
  const client = CLIENTS[Math.min(CLIENTS.length - 1, Math.floor(CLIENTS.length * r() ** 1.9))];
  const title = pick(r, titles);
  const requester = pick(r, PEOPLE);
  const place = pick(r, PLACES);

  // a equipe fica cerca de 30% mais rápida ao longo do período
  const progress = Math.max(0, Math.min(1, 1 - (now - opened) / (DAYS * DAY)));
  const pace =
    tech.pace * (1.3 - 0.4 * progress) * (season ? 1.15 : 1) * (priority === 5 ? 0.4 : 1);
  const stuck = r() < 0.05;
  const length = stuck ? (2 + r() * 17) * DAY : spread(r, hours * 0.6 * pace, 0.7) * H;
  const answered = working(opened + spread(r, 0.3 * pace, 0.7) * H);
  const solved = Math.max(working(opened + length), answered + (5 + r() * 40) * 60_000);
  const due = working(opened + { 2: 48, 3: 24, 4: 12, 5: 6 }[priority] * H);

  const isOpen = solved > now;
  const end = isOpen ? now : solved;
  const at = (f) => answered + (solved - answered) * f;
  const status = [["2", opened]];
  const waits = r() < (stuck ? 0.6 : 0.2);
  if (waits) status.push(["4", at(0.25)], ["2", at(0.7)]);
  const reopened = r() < 0.045 * (1.4 - 0.7 * progress);
  if (reopened) status.push(["5", at(0.78)], ["2", at(0.86)]);
  status.push(["5", solved]);
  const log = status.filter(([, t]) => t <= now);
  const last = log[log.length - 1];

  // parte dos chamados começa com outra equipe ou outro técnico
  const hop = r();
  const from =
    hop < 0.07
      ? pick(
          r,
          TECHS.filter((t) => t.team !== team),
        )
      : hop < 0.14
        ? pick(
            r,
            mates.filter((t) => t !== tech),
          )
        : null;
  const moved = opened + (solved - opened) * 0.18;
  const who = from && moved > now ? from : tech;
  const nameOf = (t) => `${t.last} ${t.first} (${t.id})`;
  const teamOf = (t) => `${t.team} (${TEAMS[t.team].id})`;
  const history = (of) =>
    from && who === tech && of(from) !== of(tech)
      ? `+${of(from)}|${stamp(opened)},+${of(tech)}|${stamp(moved)},-${of(from)}|${stamp(moved)}`
      : `+${of(who)}|${stamp(opened)}`;

  const replied = answered <= now;
  const touched = Math.max(
    last[1],
    replied ? answered : opened,
    opened + (end - opened) * (0.35 + 0.65 * r()),
  );
  const quick = length < 6 * H && !from && !reopened && r() < 0.62;
  return {
    numero: String(10_000 + day * MAX_PER_DAY + i),
    titulo: title,
    abertura: date(opened),
    solucao: isOpen ? null : date(solved),
    atualizacao: date(isOpen ? touched : solved),
    prazo_sla: date(due),
    status: isOpen ? Number(last[0]) : now - solved > 3 * DAY ? 6 : 5,
    prioridade: priority,
    tipo: type,
    segundos_primeira_resposta: replied ? Math.round((answered - opened) / 1000) : 0,
    equipe: who.team,
    tecnico: `${who.first} ${who.last}`,
    requerente: requester,
    categoria: category,
    cliente: client,
    localizacao: place,
    reaberturas: log.some(([s], k) => k && log[k - 1][0] === "5" && s === "2") ? 1 : 0,
    vinculado: r() < 0.02 ? 1 : 0,
    primeira_resposta: replied ? date(answered) : null,
    interacoes: replied ? (quick ? 1 : 2 + Math.floor(r() * 5)) : 0,
    historico_status: log.map(([s, t]) => `${s}|${stamp(t)}`).join(","),
    historico_equipes: history(teamOf),
    historico_tecnicos: history(nameOf),
  };
}

/** Todos os chamados abertos até `now`. */
export function tickets(now = Date.now()) {
  const today = Math.floor((now - BASE) / DAY);
  const out = [];
  for (let day = Math.max(0, today - DAYS); day <= today; day++) {
    const r = random(day * 7919 + 17);
    const d = local(BASE + day * DAY);
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    const season = [1, 11, 0, 6].includes(d.getUTCMonth());
    const count = Math.min(
      MAX_PER_DAY,
      Math.round((weekend ? 2 : 20) * (season ? 1.2 : 1) * (0.8 + 0.4 * r())),
    );
    for (let i = 0; i < count; i++)
      out.push([i, day, random(day * 7919 + i * 104_729 + 91), season]);
  }
  return out.map(([i, day, r, season]) => ticket(day, i, r, now, season)).filter(Boolean);
}
