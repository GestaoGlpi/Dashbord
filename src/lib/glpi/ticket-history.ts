/**
 * Histórico do chamado (glpi_logs) em texto compacto, como a query do PowerDash envia:
 *   status:  "2|261103100000,4|261103113000"          (status | AAMMDDHHMMSS)
 *   equipes: "+Infraestrutura (2)|261103100000,-…"     (+ atribuída, - retirada)
 * Funções puras; o banco pode cortar textos longos, então trechos incompletos são ignorados.
 */
const HOUR = 3_600_000;

export interface Hop {
  kind: "Equipe" | "Técnico";
  from: string;
  to: string;
  /** Momento da transferência (ISO). */
  at: string;
  /** Tempo com o responsável anterior, em horas. */
  hours: number;
}

/** Mudança registrada: status, ou responsável com + (atribuído) ou - (retirado). */
export interface HistoryEvent {
  value: string;
  at: number;
}

const parseStamp = (s: string, offset: string) => {
  const p = s.match(/../g)!;
  return new Date(`20${p[0]}-${p[1]}-${p[2]}T${p[3]}:${p[4]}:${p[5]}${offset}`).getTime();
};

/** Eventos em ordem de tempo. O valor pode conter vírgulas. */
export function parseEvents(text: unknown, offset = "-03:00"): HistoryEvent[] {
  const out: HistoryEvent[] = [];
  for (const m of String(text ?? "").matchAll(
    /(?:^|,)((?:(?!\|\d{12}(?:,|$)).)*)\|(\d{12})(?=,|$)/gs,
  )) {
    const at = parseStamp(m[2], offset);
    if (Number.isFinite(at)) out.push({ value: m[1].trim(), at });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Voltou de Solucionado/Fechado para um status em aberto. */
export const wasReopened = (status: HistoryEvent[]): boolean =>
  status.some((e, i) => i > 0 && /^[56]$/.test(status[i - 1].value) && /^[1-4]$/.test(e.value));

const round = (ms: number) => Math.round((ms / HOUR) * 1000) / 1000;

/**
 * Horas em Pendente até `end`; `late` conta só a parte depois do prazo e `weekdays`, só a
 * parte fora de sábados e domingos. O status vale até a mudança seguinte.
 */
export function pendingHours(
  events: HistoryEvent[],
  end: number,
  due: number | null,
): { total: number; late: number; weekdays: number } {
  let total = 0;
  let late = 0;
  let weekdays = 0;
  events.forEach((e, i) => {
    if (e.value !== "4") return;
    const stop = Math.min(events[i + 1]?.at ?? end, end);
    const spent = Math.max(0, stop - e.at);
    total += spent;
    weekdays += spent - weekendMs(e.at, stop);
    if (due != null) late += Math.max(0, stop - Math.max(e.at, due));
  });
  return { total: round(total), late: round(late), weekdays: round(weekdays) };
}

/** Atribuições quase simultâneas à primeira fazem parte da abertura, não são transferências. */
const SAME_MOMENT = 2_000;
const label = (v: string) => v.replace(/\s*\(\d+\)\s*$/, "").trim();

/**
 * Equipes que só encaminham o chamado para quem vai atender. Passar por elas não é transferência:
 * a troca conta de uma equipe de atendimento para outra.
 */
const ROUTING_TEAMS = ["triagem", "outros"];

/** Trocas de responsável: conta quando alguém novo assume, com o tempo do anterior. */
export function parseHops(kind: Hop["kind"], events: HistoryEvent[], end: number): Hop[] {
  const hops: Hop[] = [];
  const active: string[] = [];
  let holder: { name: string; since: number } | null = null;
  for (const e of events) {
    if (e.at > end) break;
    const name = label(e.value.slice(1));
    if (!name || (kind === "Equipe" && ROUTING_TEAMS.includes(name.toLowerCase()))) continue;
    if (e.value[0] === "-") {
      const i = active.lastIndexOf(name);
      if (i >= 0) active.splice(i, 1);
    } else if (e.value[0] === "+") active.push(name);
    else continue;
    const next: string | undefined = active[active.length - 1];
    const current = holder as { name: string; since: number } | null;
    // retirado antes de entrar o próximo: o chamado ainda é contado com o anterior
    if (!next || next === current?.name) continue;
    if (!current) holder = { name: next, since: e.at };
    else if (e.at - current.since <= SAME_MOMENT) current.name = next;
    else {
      hops.push({
        kind,
        from: current.name,
        to: next,
        at: new Date(e.at).toISOString(),
        hours: round(e.at - current.since),
      });
      holder = { name: next, since: e.at };
    }
  }
  return hops;
}

/** Como contar o tempo entre a abertura e a solução. */
export type TimeMode = "powerdash" | "uteis" | "corridas";
export const TIME_MODE_LABELS: Record<TimeMode, string> = {
  powerdash: "Igual às queries do PowerDash",
  uteis: "Descontar sábados e domingos exatos",
  corridas: "Horas corridas",
};

const BRT = 3 * HOUR;
const DAY = 24 * HOUR;
const dayOf = (ms: number) => Math.floor((ms - BRT) / DAY);
/** Segunda = 0 … domingo = 6, como o WEEKDAY() do MySQL. */
const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;

/** Parte do intervalo que caiu em sábado ou domingo (horário de Brasília). */
function weekendMs(startMs: number, endMs: number): number {
  let off = 0;
  for (let d = dayOf(startMs); d <= dayOf(endMs); d++) {
    if (weekday(d) < 5) continue;
    const s = d * DAY + BRT;
    off += Math.max(0, Math.min(endMs, s + DAY) - Math.max(startMs, s));
  }
  return off;
}

/** Horas entre dois momentos, segundo a regra escolhida. */
export function elapsedHours(startMs: number, endMs: number, mode: TimeMode): number {
  const raw = Math.max(0, endMs - startMs);
  if (mode === "corridas") return round(raw);
  const a = dayOf(startMs);
  const b = dayOf(endMs);
  if (mode === "powerdash")
    // a mesma conta das queries em uso: desconta 2/7 do período arredondado em semanas
    return round(Math.max(0, raw - ((b - a - weekday(b) + weekday(a) + 1) / 7) * 2 * DAY));
  return round(Math.max(0, raw - weekendMs(startMs, endMs)));
}
