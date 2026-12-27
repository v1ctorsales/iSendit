/** Verificação em duas etapas (022), lado do navegador: funções puras, sem guardar nada. */

/**
 * O que a pessoa digitou, sem espaços e hífens e em maiúsculas: 6 dígitos = `totp` (app); 16 caracteres base32 =
 * `recuperacao`; o resto = null. Espelho de server/mfa.js (mfa.test.js compara os dois).
 */
export function normalizarCodigo(texto) {
  const valor = String(texto ?? '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  if (/^\d{6}$/.test(valor)) return { tipo: 'totp', valor };
  if (/^[A-Z2-7]{16}$/.test(valor)) return { tipo: 'recuperacao', valor };
  return null;
}

/**
 * A pessoa ainda não ligou a verificação? Decide a notificação do menu e da aba Segurança. `me` = o de useMe(). Só com
 * a resposta do servidor: antes do `me` (ou num servidor sem o campo), false.
 */
export const precisaAtivarMfa = (me) => me?.usuario?.mfa?.ativa === false;

/** `ABCDEFGH` → `ABCD EFGH` (o segredo digitado à mão no app). */
export const agruparSegredo = (segredo) => (String(segredo ?? '').match(/.{1,4}/g) ?? []).join(' ');
