import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base32, codigoDoPasso, deBase32, novoSegredo, passoDe, passoDoCodigo } from './totp.js';

// Vetores SHA-1 da RFC 6238 (apêndice B), com 8 dígitos.
const SEGREDO = base32(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('RFC 6238: %i s → %s', (segundos, codigo) => {
    expect(codigoDoPasso(SEGREDO, passoDe(segundos * 1000), 8)).toBe(codigo);
  });

  it('aceita o intervalo atual, o anterior e o seguinte; recusa ±2', () => {
    const agora = 1_800_000_000_000;
    const atual = passoDe(agora);
    for (const d of [-1, 0, 1]) {
      expect(passoDoCodigo(SEGREDO, codigoDoPasso(SEGREDO, atual + d), agora), String(d)).toBe(atual + d);
    }
    for (const d of [-2, 2]) {
      expect(passoDoCodigo(SEGREDO, codigoDoPasso(SEGREDO, atual + d), agora), String(d)).toBeNull();
    }
    for (const ruim of ['', '12345', '1234567', 'abcdef']) expect(passoDoCodigo(SEGREDO, ruim, agora)).toBeNull();
  });

  it('base32: ida e volta; segredo de 32 caracteres', () => {
    for (let n = 0; n <= 24; n++) {
      const bytes = randomBytes(n);
      expect(deBase32(base32(bytes))).toEqual(bytes);
    }
    expect(base32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(() => deBase32('A1')).toThrow('base32 inválido');
    expect(novoSegredo()).toMatch(/^[A-Z2-7]{32}$/);
    expect(novoSegredo()).not.toBe(novoSegredo());
  });
});
