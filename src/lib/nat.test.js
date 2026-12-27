/*
 * NAT (023), só do front: situação da localidade, payload da regra e as regras do formulário de VIP e IP pool. A interface
 * do VIP, as faixas e as descrições são testadas junto com as do servidor em server/fortios/nat.test.js.
 */
import { describe, expect, it } from 'vitest';
import {
  mudarVip,
  natDoPayload,
  POOL_INICIAL,
  poolDoPayload,
  problemasDoPool,
  problemasDoVip,
  situacaoDoNat,
  VIP_INICIAL,
  vipDoPayload,
  vipsComInterfaceErrada,
} from './nat';

describe('regra', () => {
  it('situação pela leitura do Central NAT', () => {
    expect(situacaoDoNat(undefined)).toBeNull();
    expect(situacaoDoNat({ centralNat: true })).toBe('central_nat');
    expect(situacaoDoNat({ centralNat: false })).toBe('ok');
    expect(situacaoDoNat({ centralNat: null })).toBe('reimportar');
  });

  it.each([
    ['sem', 'accept', 'ok', { nat: 'disable', natPool: null }],
    ['interface', 'accept', 'ok', { nat: 'enable', natPool: null }],
    ['interface', 'accept', 'reimportar', { nat: 'enable', natPool: null }],
    ['pool', 'accept', 'ok', { nat: 'enable', natPool: 'P' }],
    ['pool', 'deny', 'ok', { nat: 'disable', natPool: null }],
    ['pool', 'accept', 'central_nat', { nat: 'disable', natPool: null }],
  ])('payload: %s com %s em %s', (opcao, action, situacao, esperado) => {
    expect(natDoPayload({ opcao, pool: 'P' }, { action, situacao })).toEqual(esperado);
  });

  it('a interface do VIP é conferida de novo quando a origem muda', () => {
    const vips = [{ nome: 'V', nat: { extintf: 'wan1' } }];
    const interfaces = [
      { nome: 'wan1 (alias: LINK)', tipo: 'interface', membros: [] },
      { nome: 'port5', tipo: 'interface', membros: [] },
    ];
    expect(vipsComInterfaceErrada(vips, '', interfaces)).toEqual([]);
    expect(vipsComInterfaceErrada(vips, 'wan1 (alias: LINK)', interfaces)).toEqual([]);
    expect(vipsComInterfaceErrada(vips, 'port5', interfaces)).toEqual([{ nome: 'V', extintf: 'wan1' }]);
  });
});

describe('formulário de VIP', () => {
  const vip = { ...VIP_INICIAL, extip: '200.1.1.10', mappedip: '10.0.0.5' };
  const comPortas = (extport, mappedport) => ({ ...vip, portForward: true, extport, mappedport });

  it('a porta interna acompanha a externa até ser editada', () => {
    let v = mudarVip(vip, 'extport', '443');
    expect(v.mappedport).toBe('443');
    v = mudarVip(v, 'mappedport', '8443');
    v = mudarVip(v, 'extport', '444');
    expect(v).toMatchObject({ extport: '444', mappedport: '8443' });
  });

  it('problemas', () => {
    expect(problemasDoVip(vip)).toEqual([]);
    expect(problemasDoVip(VIP_INICIAL)).toEqual([
      { campo: 'extip', motivo: 'obrigatorio' },
      { campo: 'mappedip', motivo: 'obrigatorio' },
    ]);
    expect(problemasDoVip({ ...vip, extip: '0.0.0.0', mappedip: '10.0.0.0/24' })).toEqual([
      { campo: 'extip', motivo: 'invalido' },
      { campo: 'mappedip', motivo: 'invalido' },
    ]);
    // Sem port forward, as portas não contam.
    expect(problemasDoVip({ ...vip, extport: '99999' })).toEqual([]);
    expect(problemasDoVip(comPortas('0', '65536'))).toEqual([
      { campo: 'extport', motivo: 'invalido' },
      { campo: 'mappedport', motivo: 'invalido' },
    ]);
    expect(problemasDoVip(comPortas('1000-1010', '2000-2005'))).toEqual([
      { campo: 'mappedport', motivo: 'quantidade' },
    ]);
    expect(problemasDoVip(comPortas('1000-1010', '2000-2010'))).toEqual([]);
  });

  it('payload: sem port forward, protocolo e portas não vão', () => {
    expect(vipDoPayload({ ...vip, extip: ' 200.1.1.10 ', extport: '443' })).toEqual({
      extip: '200.1.1.10',
      mappedip: '10.0.0.5',
      extintf: 'any',
      portForward: false,
    });
    expect(vipDoPayload(comPortas('443', '8443'))).toMatchObject({
      protocolo: 'TCP',
      extport: '443',
      mappedport: '8443',
    });
  });
});

describe('formulário de IP pool', () => {
  const pool = (inicio, fim) => ({ ...POOL_INICIAL, inicio, fim });
  it('problemas: a faixa é comparada como número', () => {
    expect(problemasDoPool(pool('9.0.0.0', '10.0.0.0'))).toEqual([]);
    expect(problemasDoPool(pool('200.1.1.20', '200.1.1.20'))).toEqual([]);
    expect(problemasDoPool(pool('200.1.1.30', '200.1.1.20'))).toEqual([{ campo: 'fim', motivo: 'invertida' }]);
    expect(problemasDoPool(pool('', '0.0.0.0'))).toEqual([
      { campo: 'inicio', motivo: 'obrigatorio' },
      { campo: 'fim', motivo: 'invalido' },
    ]);
  });
  it('payload', () => {
    expect(poolDoPayload(pool(' 200.1.1.20', '200.1.1.30 '))).toEqual({
      tipo: 'overload',
      inicio: '200.1.1.20',
      fim: '200.1.1.30',
    });
  });
});
