import { describe, expect, it } from 'vitest';
import * as servidor from '../../server/mfa.js';
import { agruparSegredo, normalizarCodigo, precisaAtivarMfa } from './mfa.js';

describe('precisaAtivarMfa', () => {
  it('só com o me carregado e a verificação desligada', () => {
    expect(precisaAtivarMfa({ usuario: { mfa: { ativa: false } } })).toBe(true);
    expect(precisaAtivarMfa({ usuario: { mfa: { ativa: true } } })).toBe(false);
    for (const me of [undefined, null, {}, { usuario: null }, { usuario: { mfa: null } }]) {
      expect(precisaAtivarMfa(me), JSON.stringify(me)).toBe(false);
    }
  });
});

describe('normalizarCodigo', () => {
  it('igual ao servidor', () => {
    const casos = ['123456', ' 123 456', '12345', '1234567', 'abcd-efgh-2345-wxyz', 'ABCDEFGH2345WXY1', '', null, 'x'];
    for (const c of casos) expect(normalizarCodigo(c), String(c)).toEqual(servidor.normalizarCodigo(c));
    expect(normalizarCodigo('123 456')).toEqual({ tipo: 'totp', valor: '123456' });
    expect(normalizarCodigo('abcd-efgh-2345-wxyz')).toEqual({ tipo: 'recuperacao', valor: 'ABCDEFGH2345WXYZ' });
  });
});

it('agruparSegredo separa em grupos de 4', () => {
  expect(agruparSegredo('ABCDEFGHIJ')).toBe('ABCD EFGH IJ');
  expect(agruparSegredo('')).toBe('');
});
