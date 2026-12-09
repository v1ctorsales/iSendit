/**
 * Comentário do script (auditoria, 020): o servidor acrescenta ` | ISendIt#<nº>` no fim do `set comment` de todo script.
 * Espelho de server/fortios/script.js (MARCADOR, MARCADOR_REGEX, MAX_COMENTARIO_REGRA, MAX_COMENTARIO_OBJETO); o
 * src/lib/comentario.test.js confere que são iguais aos do servidor.
 */

export const MARCADOR = 'ISendIt#';
export const MARCADOR_REGEX = /isendit#/i;
export const MAX_COMENTARIO_REGRA = 1000;
export const MAX_COMENTARIO_OBJETO = 235;

/** Tamanho depois do escape do FortiOS (`"` e `\` dobram): é o que o servidor confere contra o limite. */
export function tamanhoEscapado(texto) {
  const t = String(texto ?? '');
  return t.length + (t.match(/["\\]/g) ?? []).length;
}

/**
 * Problema do comentário, como o servidor decide (depois do trim): `'marcador'` (contém ISendIt#, qualquer caixa),
 * `'tamanho'` (acima de `max` contado escapado) ou null.
 */
export function problemaDoComentario(texto, max) {
  const t = String(texto ?? '').trim();
  if (MARCADOR_REGEX.test(t)) return 'marcador';
  if (tamanhoEscapado(t) > max) return 'tamanho';
  return null;
}
