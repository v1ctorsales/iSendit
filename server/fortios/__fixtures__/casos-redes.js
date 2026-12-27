/**
 * Casos das redes dos pedidos de VPN (T2), usados por server/fortios/redes.test.js e src/lib/redes.test.js: o servidor e o
 * formulário têm que dar o mesmo resultado. Só dados e as asserções; quem chama passa o módulo a testar.
 */
import { describe, expect, it } from 'vitest';
import { cidrToMask } from '../../net.js';

const infoDe = (cidr) => {
  const [ip, prefixo] = cidr.split('/');
  return `set subnet ${ip} ${cidrToMask(prefixo)}`;
};
export const endereco = (nome, cidr) => ({ nome, categoria: 'endereco', info: infoDe(cidr) });
export const grupo = (nome, ...membros) => ({
  nome,
  categoria: 'grupo_endereco',
  info: `set member ${membros.join(', ')}`,
});

export const NAO_SAO_SUB_REDES = [
  null,
  '',
  'set fqdn "a.com"',
  'set macaddr "aa:bb:cc:dd:ee:ff"',
  'set start-ip 10.0.0.1 set end-ip 10.0.0.9',
  'set subnet 0.0.0.0 0.0.0.0',
  'set subnet 10.0.0.0 0.0.0.0',
  'set subnet 0.0.0.0 255.255.255.255',
  'set subnet 10.0.0.0 255.0.255.0',
  'set subnet 10.0.0.300 255.255.255.0',
];

/** [entrada, rede normalizada]. */
export const NORMALIZADAS = [
  ['10.0.0.5/24', '10.0.0.0/24'],
  ['200.1.2.3/8', '200.0.0.0/8'],
  ['255.255.255.255/32', '255.255.255.255/32'],
];

export const SOBREPOSICOES = [
  ['10.0.0.0/24', '10.0.0.0/24', true],
  ['10.0.0.0/16', '10.0.5.0/24', true],
  ['10.0.5.0/24', '10.0.0.0/16', true],
  ['10.0.0.0/24', '10.0.1.0/24', false],
  ['10.0.0.0/25', '10.0.0.128/25', false],
  ['200.0.0.0/8', '10.0.0.0/8', false],
  ['200.0.0.0/8', '200.10.0.0/16', true],
  ['128.0.0.0/1', '10.0.0.0/8', false],
];

export const INVENTARIO = [
  endereco('A', '10.0.0.0/24'),
  endereco('A2', '10.0.0.7/24'),
  endereco('B', '10.0.1.0/24'),
  { nome: 'F', categoria: 'endereco', info: 'set fqdn "a.com"' },
  { nome: 'V', categoria: 'vip', info: '{}' },
  { nome: 'A', categoria: 'servico', info: 'TCP 1' },
  grupo('G', 'A', 'B'),
  grupo('GG', 'G', 'A2'),
  grupo('RUIM', 'A', 'F'),
  grupo('RUIM2', 'RUIM', 'B'),
  grupo('SUMIU', 'A', 'NAO_EXISTE'),
  grupo('COM_VIP', 'A', 'V'),
  grupo('L1', 'A', 'L2'),
  grupo('L2', 'L1', 'B'),
  grupo('SO_LACO', 'SO_LACO'),
  grupo('ALIAS_G', 'G'),
  grupo('DUAS_VEZES', 'G', 'ALIAS_G'),
  { nome: 'VAZIO', categoria: 'grupo_endereco', info: null },
];

/** [nomes escolhidos, redes, inválidos]. */
export const EXPANSOES = [
  [['A'], ['10.0.0.0/24'], []],
  [['A', 'A2'], ['10.0.0.0/24'], []],
  [['GG'], ['10.0.0.0/24', '10.0.1.0/24'], []],
  // Laço não trava, e o mesmo grupo por dois caminhos não invalida.
  [['L1'], ['10.0.0.0/24', '10.0.1.0/24'], []],
  [['DUAS_VEZES'], ['10.0.0.0/24', '10.0.1.0/24'], []],
  [['SO_LACO'], [], ['SO_LACO']],
  // Um membro que não serve invalida o grupo inteiro.
  [
    ['A', 'F', 'V', 'RUIM', 'RUIM2', 'SUMIU', 'COM_VIP', 'VAZIO', 'NAO_EXISTE'],
    ['10.0.0.0/24'],
    ['F', 'V', 'RUIM', 'RUIM2', 'SUMIU', 'COM_VIP', 'VAZIO', 'NAO_EXISTE'],
  ],
];

/** Os mesmos testes para o módulo do servidor e o do front. */
export function testarRedes({
  redeDoInfo,
  redeParaCidr,
  ipNaRede,
  expandirRedes,
  redesSobrepostas,
  MAX_REDES_POR_LADO,
}) {
  const rede = (cidr) => redeDoInfo(infoDe(cidr));

  describe('redes (casos do servidor e do front)', () => {
    it.each(NORMALIZADAS)('%s → %s', (entrada, saida) => expect(redeParaCidr(rede(entrada))).toBe(saida));
    it.each(NAO_SAO_SUB_REDES)('%s não é uma sub-rede', (info) => expect(redeDoInfo(info)).toBeNull());

    it.each(SOBREPOSICOES)('%s × %s = %s', (a, b, sim) => {
      expect(redesSobrepostas([rede(a)], [rede(b)]) !== null).toBe(sim);
      expect(redesSobrepostas([rede(b)], [rede(a)]) !== null).toBe(sim);
    });

    it('IP dentro da rede', () => {
      expect(ipNaRede('200.1.2.255', rede('200.1.2.0/24'))).toBe(true);
      expect(ipNaRede('200.1.3.0', rede('200.1.2.0/24'))).toBe(false);
    });

    it.each(EXPANSOES)('expandir %j', (nomes, cidrs, invalidos) => {
      const r = expandirRedes(nomes, INVENTARIO);
      expect(r.redes.map(redeParaCidr)).toEqual(cidrs);
      expect(r.invalidos).toEqual(invalidos);
    });

    it('cada rede leva o objeto escolhido, não o membro', () => {
      expect(expandirRedes(['GG'], INVENTARIO).redes.map((r) => r.nome)).toEqual(['GG', 'GG']);
    });

    it('limite por lado', () => expect(MAX_REDES_POR_LADO).toBe(100));
  });
}
