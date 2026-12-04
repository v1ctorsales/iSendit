/**
 * Leitura e validação das chaves de criptografia de campos (docs/cripto.md). Função pura: recebe as variáveis
 * e devolve as chaves decodificadas e a lista de problemas. Os problemas citam só o NOME da variável e o motivo,
 * nunca o valor.
 *
 * CRIPTO_CHAVES              "v1:<base64 de 32 bytes>,v2:<...>"  (todas são usadas para ler)
 * CRIPTO_CHAVE_ATIVA         "v1"  (a usada para cifrar; tem que estar em CRIPTO_CHAVES)
 * CRIPTO_INDICE_CHAVE        "<base64 de 32 bytes>"  (HMAC dos índices cegos)
 * CRIPTO_INDICE_CHAVE_ANTERIOR  opcional, só durante a troca da chave de índice
 */

export const KID = /^v\d+$/;

/** base64 (ou base64url) que decodifica para exatamente 32 bytes; senão null. */
function chave32(texto) {
  const limpo = String(texto ?? '').trim();
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(limpo)) return null;
  const buf = Buffer.from(limpo.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return buf.length === 32 ? buf : null;
}

export function lerChavesCripto(vars) {
  const problemas = [];
  const chaves = new Map();

  const lista = String(vars.CRIPTO_CHAVES ?? '').trim();
  if (!lista) problemas.push('CRIPTO_CHAVES');
  else {
    for (const item of lista
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const i = item.indexOf(':');
      const kid = i > 0 ? item.slice(0, i) : '';
      const buf = i > 0 ? chave32(item.slice(i + 1)) : null;
      if (!KID.test(kid)) problemas.push('CRIPTO_CHAVES (kid inválido: use v1, v2…)');
      else if (chaves.has(kid)) problemas.push(`CRIPTO_CHAVES (kid ${kid} repetido)`);
      else if (!buf) problemas.push(`CRIPTO_CHAVES (a chave ${kid} não tem 32 bytes em base64)`);
      else chaves.set(kid, buf);
    }
    if (!chaves.size && !problemas.length) problemas.push('CRIPTO_CHAVES');
  }

  const ativa = String(vars.CRIPTO_CHAVE_ATIVA ?? '').trim();
  if (!ativa) problemas.push('CRIPTO_CHAVE_ATIVA');
  else if (!KID.test(ativa)) problemas.push('CRIPTO_CHAVE_ATIVA (kid inválido)');
  else if (!chaves.has(ativa)) problemas.push('CRIPTO_CHAVE_ATIVA (não está em CRIPTO_CHAVES)');

  let indice = null;
  if (!String(vars.CRIPTO_INDICE_CHAVE ?? '').trim()) problemas.push('CRIPTO_INDICE_CHAVE');
  else if (!(indice = chave32(vars.CRIPTO_INDICE_CHAVE)))
    problemas.push('CRIPTO_INDICE_CHAVE (não tem 32 bytes em base64)');

  let indiceAnterior = null;
  if (String(vars.CRIPTO_INDICE_CHAVE_ANTERIOR ?? '').trim()) {
    indiceAnterior = chave32(vars.CRIPTO_INDICE_CHAVE_ANTERIOR);
    if (!indiceAnterior) problemas.push('CRIPTO_INDICE_CHAVE_ANTERIOR (não tem 32 bytes em base64)');
  }

  return { chaves, ativa, indice, indiceAnterior, problemas };
}
