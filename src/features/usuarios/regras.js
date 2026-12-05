/** Regras dos usuários que as telas compartilham (mesmos limites do servidor, migration 012). */
export const MAX_NOME_USUARIO = 100;
export const PERFIS = ['analista', 'admin'];

/** Iniciais para o avatar ("Ana Souza" → "AS"; sem nome, a primeira letra do e-mail). */
export function iniciais(nome, email) {
  const partes = String(nome ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length >= 2) return (partes[0][0] + partes.at(-1)[0]).toUpperCase();
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return String(email ?? '?')
    .slice(0, 1)
    .toUpperCase();
}

/** "há 5 minutos" / "5 minutes ago" no idioma ativo (Intl.RelativeTimeFormat). */
export function tempoRelativo(data, locale, agora = Date.now()) {
  const s = Math.round((new Date(data).getTime() - agora) / 1000);
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 60) return fmt.format(s, 'second');
  if (abs < 3600) return fmt.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return fmt.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 30) return fmt.format(Math.round(s / 86400), 'day');
  if (abs < 86400 * 365) return fmt.format(Math.round(s / (86400 * 30)), 'month');
  return fmt.format(Math.round(s / (86400 * 365)), 'year');
}
