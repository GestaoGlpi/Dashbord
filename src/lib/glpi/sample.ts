import type { Dataset, Ticket } from "./types";

/**
 * Dados FICTÍCIOS de exemplo, gerados de forma determinística.
 * Não representam o atendimento real da PontesTur (inclusive o histórico de reabertura).
 */

const TEAMS = ["Sistemas", "Infraestrutura", "Inovação", "Service Desk"];
const CATEGORIES = [
  "Rede",
  "E-mail",
  "Acesso/Senha",
  "Impressora",
  "ERP",
  "Hardware",
  "Telefonia",
  "Software",
];
const CLIENTS = [
  "Hotel Sol",
  "Pousada Mar Azul",
  "Agência Centro",
  "Resort Lagoa",
  "Matriz PontesTur",
  "Filial Norte",
];
const TECHS: Record<string, string[]> = {
  Sistemas: ["Ana Ribeiro", "Bruno Lima"],
  Infraestrutura: ["Carlos Souza", "Diego Alves"],
  Inovação: ["Elisa Martins"],
  "Service Desk": ["Fernanda Costa", "Gabriel Rocha", "Helena Dias"],
};
const REQUESTERS = [
  "Recepção",
  "Financeiro",
  "Reservas",
  "Comercial",
  "RH",
  "Diretoria",
  "Operações",
];
const TITLES: Record<string, string[]> = {
  Rede: ["Sem acesso à internet", "Wi-Fi instável no lobby", "VPN não conecta"],
  "E-mail": ["Caixa de e-mail cheia", "Não recebe e-mails externos", "Configurar assinatura"],
  "Acesso/Senha": ["Redefinir senha", "Usuário bloqueado", "Liberar acesso a pasta"],
  Impressora: ["Impressora sem toner", "Atolamento de papel", "Instalar impressora"],
  ERP: ["Erro ao emitir nota", "Relatório do ERP lento", "Ajuste de cadastro"],
  Hardware: ["Computador não liga", "Troca de monitor", "Teclado com defeito"],
  Telefonia: ["Ramal mudo", "Configurar ramal novo", "URA com falha"],
  Software: ["Instalar pacote Office", "Atualizar navegador", "Licença expirada"],
};

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateSampleDataset(referenceDate = new Date(), months = 14, seed = 42): Dataset {
  const rnd = mulberry32(seed);
  const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
  const ref = new Date(referenceDate);
  ref.setMinutes(0, 0, 0);
  const start = new Date(ref.getFullYear(), ref.getMonth() - (months - 1), 1);
  const tickets: Ticket[] = [];
  let id = 10_000;
  for (let d = new Date(start); d <= ref; d.setDate(d.getDate() + 1)) {
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const n = Math.floor(rnd() * (weekend ? 4 : 11)) + (weekend ? 0 : 3);
    for (let i = 0; i < n; i++) {
      const opened = new Date(d);
      opened.setHours(7 + Math.floor(rnd() * 12), Math.floor(rnd() * 60));
      if (opened > ref) continue;
      const team = pick(TEAMS);
      const category = pick(CATEGORIES);
      const ageH = (ref.getTime() - opened.getTime()) / 3_600_000;
      const difficulty =
        category === "ERP" || category === "Rede" ? 2.2 : category === "Hardware" ? 1.6 : 1;
      const solutionHours = Math.round(rnd() ** 2.2 * 60 * difficulty * 10) / 10 + 0.3;
      const solved = solutionHours < ageH && rnd() > 0.04;
      tickets.push({
        id: ++id,
        title: pick(TITLES[category]),
        openedAt: opened.toISOString(),
        firstResponseMin: Math.round(5 + rnd() ** 2 * 120),
        solutionHours: solved ? solutionHours : null,
        status: solved ? "Solucionado" : "Em aberto",
        team,
        technician: pick(TECHS[team]),
        category,
        client: pick(CLIENTS),
        requester: pick(REQUESTERS),
        reopened: solved ? rnd() < 0.07 : false,
      });
    }
  }
  return {
    source: "sample",
    label: "Dados de exemplo (fictícios)",
    referenceDate: ref.toISOString(),
    coverageStart: start.toISOString(),
    syncedAt: null,
    tickets,
  };
}
