import { describe, expect, it } from 'vitest';
import { INVENTARIO, testarRedes } from '../../server/fortios/__fixtures__/casos-redes.js';
import * as redes from './redes';

testarRedes(redes);

describe('sugestões', () => {
  it('só sub-redes e grupos só de sub-redes', () => {
    expect(INVENTARIO.filter(redes.filtroDeRedes(INVENTARIO)).map((o) => o.nome)).toEqual([
      'A',
      'A2',
      'B',
      'G',
      'GG',
      'L1',
      'L2',
      'ALIAS_G',
      'DUAS_VEZES',
    ]);
  });
});
