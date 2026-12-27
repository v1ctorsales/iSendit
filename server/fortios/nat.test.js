/*
 * NAT (023), funções puras: formato do inventário e do chamado, textos e a checagem da interface do VIP. Os casos da
 * interface, das faixas e das descrições rodam no servidor e no front (src/lib/nat.js): os dois têm que concordar.
 */
import { describe, expect, it } from 'vitest';
import * as front from '../../src/lib/nat.js';
import * as nat from './nat.js';

const INTERFACES = [
  { nome: 'wan1', tipo: 'interface', membros: [] },
  { nome: 'port5', tipo: 'interface', membros: [] },
  { nome: 'ZONA_WAN', tipo: 'zona', membros: ['wan2', 'port7'] },
  { nome: 'virtual-wan-link', tipo: 'sdwan', membros: ['lte1'] },
];

describe.each([
  ['servidor', nat],
  ['front', front],
])('interface do VIP (%s)', (_lado, m) => {
  it.each([
    ['extintf any', 'any', 'port5', true],
    ['sem extintf (= any)', null, 'port5', true],
    ['a própria origem', 'wan1', 'wan1', true],
    ['origem any', 'wan1', 'any', true],
    ['membro da zona de origem', 'wan2', 'ZONA_WAN', true],
    ['membro da zona SD-WAN de origem', 'lte1', 'virtual-wan-link', true],
    ['outra interface', 'wan1', 'port5', false],
    ['zona que não tem a interface', 'wan1', 'ZONA_WAN', false],
    ['SD-WAN que não tem a interface', 'wan2', 'virtual-wan-link', false],
  ])('%s', (_caso, extintf, origem, serve) => {
    expect(m.interfaceDoVipServe(extintf, origem, INTERFACES)).toBe(serve);
  });

  it('interfaces do VIP pedido: comuns e membros de zonas, nunca a zona', () => {
    const nomes = [...m.interfacesParaVip(INTERFACES)].filter((n) => n !== 'any');
    expect(nomes.sort()).toEqual(['lte1', 'port5', 'port7', 'wan1', 'wan2']);
  });

  it('IP como número sem sinal e quantidade de portas', () => {
    expect(m.ipParaNumero('10.0.0.0')).toBeGreaterThan(m.ipParaNumero('9.0.0.0'));
    expect(m.ipParaNumero('200.0.0.1')).toBeGreaterThan(m.ipParaNumero('127.255.255.255'));
    expect(m.quantidadeDePortas('443')).toBe(1);
    expect(m.quantidadeDePortas('1000-1010')).toBe(11);
  });
});

describe('front: alias, situação da localidade e payload', () => {
  it('origem com alias', () => {
    const comAlias = [{ nome: 'wan1 (alias: INTERNET)', tipo: 'interface', membros: [] }];
    expect(front.interfaceDoVipServe('wan1', 'wan1 (alias: INTERNET)', comAlias)).toBe(true);
    expect(front.interfacesParaVip(comAlias)).toEqual(['any', 'wan1']);
  });

  it('vipsComInterfaceErrada: só os errados, e nada sem origem', () => {
    const vips = [
      { nome: 'V1', nat: { extintf: 'wan1' } },
      { nome: 'V2', nat: { extintf: 'any' } },
    ];
    expect(front.vipsComInterfaceErrada(vips, 'port5', INTERFACES)).toEqual([{ nome: 'V1', extintf: 'wan1' }]);
    expect(front.vipsComInterfaceErrada(vips, 'wan1', INTERFACES)).toEqual([]);
    expect(front.vipsComInterfaceErrada(vips, '', INTERFACES)).toEqual([]);
  });

  it('situacaoDoNat e estadoDoCentralNat', () => {
    expect(front.situacaoDoNat(undefined)).toBeNull();
    expect(front.situacaoDoNat({ centralNat: true })).toBe('central_nat');
    expect(front.situacaoDoNat({ centralNat: false })).toBe('ok');
    expect(front.situacaoDoNat({ centralNat: null })).toBe('reimportar');
    expect([true, false, null].map(front.estadoDoCentralNat)).toEqual(['ligado', 'desligado', 'desconhecido']);
  });

  it('natDoPayload', () => {
    const aceita = { action: 'accept', situacao: 'ok' };
    expect(front.natDoPayload({ opcao: 'sem', pool: 'P' }, aceita)).toEqual({ nat: 'disable', natPool: null });
    expect(front.natDoPayload({ opcao: 'interface', pool: 'P' }, aceita)).toEqual({ nat: 'enable', natPool: null });
    expect(front.natDoPayload({ opcao: 'pool', pool: 'P' }, aceita)).toEqual({ nat: 'enable', natPool: 'P' });
    for (const ctx of [
      { action: 'deny', situacao: 'ok' },
      { action: 'accept', situacao: 'central_nat' },
    ]) {
      expect(front.natDoPayload({ opcao: 'pool', pool: 'P' }, ctx)).toEqual({ nat: 'disable', natPool: null });
    }
  });
});

describe('formato', () => {
  const VIP = { extip: '200.1.1.10', mappedip: '10.0.0.5', extintf: 'any' };
  const PF = { ...VIP, portforward: true, protocolo: 'TCP', extport: '443', mappedport: '8443' };

  it('descrições iguais no servidor (JSON do inventário) e no front (formulário)', () => {
    expect(nat.descricaoDeNat('vip', nat.infoDoVip(VIP))).toBe('200.1.1.10 → 10.0.0.5');
    expect(front.descricaoDoVip(VIP)).toBe('200.1.1.10 → 10.0.0.5');
    expect(nat.descricaoDeNat('vip', nat.infoDoVip(PF))).toBe('200.1.1.10 → 10.0.0.5 · TCP 443 → 8443');
    expect(front.descricaoDoVip({ ...PF, portForward: true })).toBe('200.1.1.10 → 10.0.0.5 · TCP 443 → 8443');
    const pool = { tipo: 'overload', inicio: '200.1.1.20', fim: '200.1.1.30' };
    expect(nat.descricaoDeNat('ippool', nat.infoDoPool(pool))).toBe('200.1.1.20 - 200.1.1.30 · overload');
    expect(front.descricaoDoPool(pool)).toBe('200.1.1.20 - 200.1.1.30 · overload');
    expect(nat.descricaoDeNat('grupo_vip', nat.infoDoGrupoVip({ membros: ['A', 'B'] }))).toBe('set member A, B');
  });

  it('nat_info por tipo de chamado', () => {
    expect(nat.natInfoDoChamado('regrafw', { pool: '' })).toBeNull();
    expect(JSON.parse(nat.natInfoDoChamado('regrafw', { pool: 'P' }))).toEqual({ pool: 'P' });
    // Sem port forward, protocolo e portas ficam null mesmo que venham.
    expect(JSON.parse(nat.natInfoDoChamado('vip', { ...PF, portforward: false }))).toEqual({
      ...VIP,
      portforward: false,
      protocolo: null,
      extport: null,
      mappedport: null,
    });
    expect(nat.natInfoDoChamado('fqdn', {})).toBeNull();
  });

  it('JSON ausente ou quebrado não derruba a leitura', () => {
    for (const ruim of [null, '', '{', '[]', '"x"']) expect(nat.lerJsonDeNat(ruim)).toBeNull();
    expect(nat.descricaoDeNat('vip', '{')).toBeNull();
    expect(nat.natParaResposta('vip', null)).toEqual({ tipo: 'static-nat', extintf: 'any' });
  });

  it('access-proxy não vale no destino', () => {
    expect(nat.ehVipDeDestino('vip', nat.infoDoVip(VIP))).toBe(true);
    expect(nat.ehVipDeDestino('vip', nat.infoDoVip({ ...VIP, tipo: 'access-proxy' }))).toBe(false);
    expect(nat.ehVipDeDestino('grupo_vip', null)).toBe(true);
    expect(nat.ehVipDeDestino('ippool', null)).toBe(false);
  });

  it('ehIpDeNat', () => {
    expect(['1.2.3.4', '255.255.255.255'].every(nat.ehIpDeNat)).toBe(true);
    expect(['0.0.0.0', '1.2.3', '1.2.3.256', '01.2.3.4', '1.2.3.4\n', '', null].some(nat.ehIpDeNat)).toBe(false);
  });
});
