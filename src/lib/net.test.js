import { describe, expect, it } from 'vitest';
import { isByte, isFaixaDePorta, normalizarMac, separarPortas } from './net.js';
import { lerFaixaDePorta, normalizarMac as normalizarMacServidor } from '../../server/net.js';

describe('MAC e portas (T0 fase 3): o front espelha o servidor', () => {
  it.each([
    ['AA-BB-CC-DD-EE-FF', 'aa:bb:cc:dd:ee:ff'],
    [' aa:bb:cc:dd:ee:0f ', 'aa:bb:cc:dd:ee:0f'],
    ['aa:bb-cc:dd:ee:ff', null],
    ['aa:bb:cc:dd:ee', null],
    ['aabbccddeeff', null],
    ['gg:bb:cc:dd:ee:ff', null],
  ])('normalizarMac(%s)', (entrada, esperado) => {
    expect(normalizarMac(entrada)).toBe(esperado);
    expect(normalizarMacServidor(entrada)).toBe(esperado);
  });

  it.each([
    ['443', 1, true],
    ['1000-2000', 1, true],
    ['0', 1, false],
    ['0', 0, true],
    ['65535', 1, true],
    ['65536', 1, false],
    ['2000-1000', 1, false],
    ['80-', 1, false],
    ['http', 1, false],
  ])('faixa %s (mínimo %i) = %s', (entrada, min, esperado) => {
    expect(isFaixaDePorta(entrada, { min })).toBe(esperado);
    expect(Boolean(lerFaixaDePorta(entrada, { min }))).toBe(esperado);
  });

  it('separarPortas e isByte', () => {
    expect(separarPortas(' 443  8443,9000-9100;53 ')).toEqual(['443', '8443', '9000-9100', '53']);
    expect([isByte('0'), isByte('255'), isByte('256'), isByte(''), isByte('8a')]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
