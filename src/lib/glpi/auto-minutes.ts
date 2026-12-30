/** Intervalos da atualização automática no servidor, em minutos (0 = desligada). */
export const AUTO_MINUTES = [0, 1, 5, 15, 30, 60] as const;
export type AutoMinutesValue = (typeof AUTO_MINUTES)[number];

export const AUTO_MINUTES_OPTIONS = AUTO_MINUTES.map((m) => ({
  value: String(m),
  label: !m ? "Desligada" : m === 1 ? "A cada minuto" : `A cada ${m} minutos`,
}));
