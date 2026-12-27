import { describe, expect, it } from 'vitest';
import { resolvedorDeNomes, mergeTokens } from '../components/forms/chips.js';
import { objetoDoChamado, sugestoesDoCampo } from './inventario.js';

const OBJETOS = [
  { nome: 'REDE', info: 'set subnet 10.0.0.0 255.255.255.0', categoria: 'endereco' },
  { nome: 'LEGADO', info: 'set fqdn "x"' },
  { nome: 'MAC', info: 'set macaddr "aa"', categoria: 'endereco' },
  { nome: 'GRP', info: 'set member REDE, LEGADO', categoria: 'grupo_endereco' },
  { nome: 'HTTPS', info: 'TCP 443', categoria: 'servico' },
  { nome: 'Web Access', info: 'set member HTTPS', categoria: 'grupo_servico' },
  { nome: 'joao', info: 'password', categoria: 'usuario' },
  { nome: 'VPN', info: null, categoria: 'grupo_usuario' },
];

describe('sugestoesDoCampo (T0)', () => {
  const nomes = (campo) => sugestoesDoCampo(OBJETOS, campo).map((o) => o.nome);
  it('cada campo só com a sua categoria; destino sem MAC; legado = endereço', () => {
    expect(nomes('enderecoOrigem')).toEqual(['REDE', 'LEGADO', 'MAC', 'GRP']);
    expect(nomes('enderecoDestino')).toEqual(['REDE', 'LEGADO', 'GRP']);
    expect(nomes('servico')).toEqual(['HTTPS', 'Web Access']);
    expect(nomes('usuario')).toEqual(['joao']);
    expect(nomes('grupoUsuario')).toEqual(['VPN']);
  });
  it('grupo marcado e membros legíveis', () => {
    expect(sugestoesDoCampo(OBJETOS, 'servico')).toEqual([
      { nome: 'HTTPS', info: 'TCP 443', grupo: false },
      { nome: 'Web Access', info: 'HTTPS', grupo: true },
    ]);
  });
});

describe('NAT (023): VIP só no destino, IP pool só no campo dele', () => {
  const lista = [
    ...OBJETOS,
    { nome: 'VIP_WEB', info: '200.1.1.10 → 10.0.0.5', categoria: 'vip', nat: { tipo: 'static-nat', extintf: 'wan1' } },
    { nome: 'ZTNA', info: '200.1.1.11 → ?', categoria: 'vip', nat: { tipo: 'access-proxy', extintf: 'any' } },
    {
      nome: 'GRP_VIP',
      info: 'set member VIP_WEB',
      categoria: 'grupo_vip',
      nat: { extintf: 'wan1', membros: ['VIP_WEB'] },
    },
    { nome: 'POOL', info: '200.1.1.20 - 200.1.1.30 · overload', categoria: 'ippool', nat: { tipo: 'overload' } },
  ];
  const nomes = (campo) => sugestoesDoCampo(lista, campo).map((o) => o.nome);

  it('cada campo com a sua categoria; access-proxy nunca', () => {
    expect(nomes('enderecoOrigem')).toEqual(['REDE', 'LEGADO', 'MAC', 'GRP']);
    expect(nomes('enderecoDestino')).toEqual(['REDE', 'LEGADO', 'GRP', 'VIP_WEB', 'GRP_VIP']);
    expect(nomes('servico')).toEqual(['HTTPS', 'Web Access']);
    expect(nomes('ippool')).toEqual(['POOL']);
  });

  it('selo VIP, grupo e descrição', () => {
    expect(sugestoesDoCampo(lista, 'enderecoDestino').slice(-2)).toEqual([
      { nome: 'VIP_WEB', info: '200.1.1.10 → 10.0.0.5', grupo: false, vip: true },
      { nome: 'GRP_VIP', info: 'VIP_WEB', grupo: true, vip: true },
    ]);
  });

  it('objeto recém-pedido: descrição e `nat` iguais aos que a lista do servidor devolve', () => {
    const vip = { extip: '200.1.1.10', mappedip: '10.0.0.5', extintf: 'wan1', portForward: true };
    expect(
      objetoDoChamado({
        formType: 'vip',
        nome: 'V',
        vip: { ...vip, protocolo: 'TCP', extport: '443', mappedport: '8443' },
        taskId: 9,
        numero: 3,
      })
    ).toEqual({
      nome: 'V',
      info: '200.1.1.10 → 10.0.0.5 · TCP 443 → 8443',
      categoria: 'vip',
      nat: { tipo: 'static-nat', extintf: 'wan1' },
      pendente: { tarefaId: 9, numero: 3, status: 'aberto' },
    });
    expect(
      objetoDoChamado({
        formType: 'ippool',
        nome: 'P',
        ippool: { tipo: 'one-to-one', inicio: '200.1.1.20', fim: '200.1.1.20' },
        taskId: 9,
      })
    ).toMatchObject({
      info: '200.1.1.20 - 200.1.1.20 · one-to-one',
      categoria: 'ippool',
      nat: { tipo: 'one-to-one' },
    });
  });
});

describe('resolvedorDeNomes', () => {
  it('exato, depois o único sem diferenciar maiúsculas; ambíguo ou inexistente = undefined', () => {
    const r = resolvedorDeNomes(['HTTPS', 'DNS', 'Dns', 'Web-8443']);
    expect(r('HTTPS')).toBe('HTTPS');
    expect(r('https')).toBe('HTTPS');
    expect(r('web-8443')).toBe('Web-8443');
    expect(r('Dns')).toBe('Dns');
    expect(r('dns')).toBeUndefined();
    expect(r('FTP')).toBeUndefined();
  });
  it('colar "a, b, c": entram os que existem (com o nome do inventário), o resto volta como rejeitado', () => {
    const resolve = resolvedorDeNomes(['HTTPS', 'SSH']);
    expect(mergeTokens([], 'https, FTP, SSH, x', { resolve })).toEqual({
      value: ['HTTPS', 'SSH'],
      rejected: ['FTP', 'x'],
    });
  });
});
