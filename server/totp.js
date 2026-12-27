import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/*
 * TOTP (RFC 6238) da verificação em duas etapas: SHA-1, 6 dígitos e 30 s, o que todo app autenticador aceita. Conferido
 * com os vetores da RFC em totp.test.js.
 */

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const PASSO_S = 30;

/** Bytes → base32 (RFC 4648) maiúsculo, sem `=`. */
export function base32(bytes) {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
    valor &= (1 << bits) - 1;
  }
  return bits ? saida + ALFABETO[(valor << (5 - bits)) & 31] : saida;
}

export function deBase32(texto) {
  let bits = 0;
  let valor = 0;
  const saida = [];
  for (const c of texto) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('base32 inválido');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      saida.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
    valor &= (1 << bits) - 1;
  }
  return Buffer.from(saida);
}

/** Segredo novo: 160 bits (32 caracteres). */
export const novoSegredo = () => base32(randomBytes(20));

/** Código de um intervalo (HOTP, RFC 4226; SHA-1 e 6 dígitos, o que todo app autenticador aceita). */
export function codigoDoPasso(segredo, passo, digitos = 6) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', deBase32(segredo)).update(contador).digest();
  const n = h.readUInt32BE(h[19] & 15) & 0x7fffffff;
  return String(n % 10 ** digitos).padStart(digitos, '0');
}

export const passoDe = (ms) => Math.floor(ms / 1000 / PASSO_S);

/** O intervalo em que `codigo` vale (o atual, o anterior ou o seguinte: relógio do celular fora de hora), ou null. */
export function passoDoCodigo(segredo, codigo, agora = Date.now()) {
  if (!/^\d{6}$/.test(codigo)) return null;
  const atual = passoDe(agora);
  let achado = null;
  for (const passo of [atual, atual - 1, atual + 1]) {
    const igual = timingSafeEqual(Buffer.from(codigoDoPasso(segredo, passo)), Buffer.from(codigo));
    if (igual && achado === null) achado = passo;
  }
  return achado;
}
