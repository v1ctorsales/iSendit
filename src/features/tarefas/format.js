/**
 * Formatação dos campos de tarefa para exibição, no idioma ativo.
 * `t` e `locale` vêm do useI18n(); os valores gravados (0/1, 'accept', status) nunca mudam.
 */

const OPCOES_DATA = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
const formatadores = new Map();

/** Data e hora com ano, no formato do locale (pt-BR: 03/12/2026 14:05; en-US: 12/03/2026 02:05 PM). */
export function formatDate(value, locale = 'pt-BR') {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  if (!formatadores.has(locale)) formatadores.set(locale, new Intl.DateTimeFormat(locale, OPCOES_DATA));
  return formatadores.get(locale).format(date).replace(',', '');
}

/** Rótulo de uma coluna da tarefa (`tarefas.rotulos.*`); coluna desconhecida vira "Nome da coluna". */
export function formatKey(key, t) {
  const chave = `tarefas.rotulos.${key}`;
  const rotulo = t(chave);
  if (rotulo !== chave) return rotulo;
  const text = String(key).replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

/** true para 1, '1', true, 'true', 'enable', 'accept'. */
function isOn(value) {
  if (typeof value === 'string') {
    return ['1', 'true', 'enable', 'enabled', 'accept'].includes(value.trim().toLowerCase());
  }
  return value === true || value === 1;
}

/** NAT gravado como 0/1 (ou 'enable'/'disable' em dados antigos). Corrige o bug B4. */
export function formatNat(value, t) {
  return t(isOn(value) ? 'tarefas.valores.natAtivado' : 'tarefas.valores.natDesativado');
}

/** Ação gravada como 1 (accept) / 0 (deny). */
export function formatAcao(value, t) {
  return t(isOn(value) ? 'tarefas.valores.accept' : 'tarefas.valores.deny');
}

export const isAccept = isOn;

/** Campos guardados como "a,b,c" → ['a','b','c']. */
export function splitList(value) {
  if (value === null || value === undefined) return [];
  return String(value)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

/** `{ t, locale }` do useI18n(). */
export function formatValue(key, value, { t, locale }) {
  if (value === null || value === undefined || value === '') return '';
  switch (key) {
    case 'created_at':
      return formatDate(value, locale);
    case 'nat':
      return formatNat(value, t);
    case 'acao':
      return formatAcao(value, t);
    case 'mascara': {
      const m = String(value).replace('/', '');
      return m ? `/${m}` : '';
    }
    default:
      return String(value);
  }
}
