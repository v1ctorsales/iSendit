/* T2: contrato do script de VPN (snapshots). A PSK nunca está aqui: a linha pendente é trocada no navegador. */
import { describe, expect, it } from 'vitest';
import { buildVpnScript, lerVpnInfo, LINHA_PSK_PENDENTE, propostaDaFase1, regrasDaVpn, vpnDaRegra } from './vpn.js';

const INFO = {
  v: 1,
  wan: { interface: 'wan1', zona: 'virtual-wan-link', ip: '203.0.113.2' },
  peer: '198.51.100.20',
  interfaceLocal: 'ZONA_LAN',
  servicos: ['ALL'],
  gerarRegras: true,
  redesLocais: ['REDE_LAN'],
  redesRemotas: ['REDE_FILIAL'],
  cidrLocais: ['10.10.0.0/24'],
  cidrRemotas: ['10.20.0.0/24'],
  ike: 2,
  dpd: 'on-idle',
  seletores: 'todos',
  fase1: { proposta: 'aes256-sha256', dh: 14, keylife: 86400 },
  fase2: { proposta: 'aes256-sha256', pfs: true, dh: 14, keylife: 43200 },
};
const gerar = (info = {}, desc = '') =>
  buildVpnScript({ nome: 'VPN-SP', info: { ...INFO, ...info }, desc, numeroChamado: 123 });

describe('buildVpnScript', () => {
  it.each([
    ['padrão', {}, 'Matriz e filial SP'],
    ['seletores específicos, IKEv2', { seletores: 'especificos' }],
    ['seletores específicos, IKEv1', { seletores: 'especificos', ike: 1 }],
    ['IKEv1, todos', { ike: 1, dpd: 'on-demand' }],
    [
      'GCM',
      {
        fase1: { proposta: propostaDaFase1('aes256gcm'), dh: 20, keylife: 28800 },
        fase2: { proposta: 'aes256gcm', pfs: true, dh: 21, keylife: 3600 },
      },
    ],
    ['PFS desligado', { fase2: { proposta: 'aes128-sha256', pfs: false, dh: null, keylife: 43200 } }],
    ['sem regras', { gerarRegras: false, interfaceLocal: null, servicos: [] }],
    [
      'várias redes e serviços, grupo expandido',
      {
        redesLocais: ['REDE_LAN', 'REDE_DMZ'],
        redesRemotas: ['GRP_FILIAL'],
        cidrRemotas: ['10.20.0.0/24', '172.16.0.0/12'],
        servicos: ['HTTPS', 'SSH'],
      },
    ],
    ['escape no comentário e nos nomes', { redesLocais: ['LAN "A"'] }, 'com "aspas" e \\barra'],
  ])('%s', (_, info, desc) => expect(gerar(info, desc)).toMatchSnapshot());

  it('a linha da PSK sai uma vez, sozinha, sem aspas', () => {
    const linhas = gerar()
      .split('\n')
      .filter((l) => /psk/i.test(l));
    expect(linhas).toEqual([`    ${LINHA_PSK_PENDENTE}`]);
    expect(LINHA_PSK_PENDENTE).not.toContain('"');
  });

  it('todo edit leva o marcador do chamado; sem número não há script', () => {
    const script = gerar();
    expect(script.match(/^ {4}edit /gm)).toHaveLength(6);
    expect(script.match(/ISendIt#123"/g)).toHaveLength(6);
    expect(script).not.toMatch(/set nat|ippool/);
    expect(() => buildVpnScript({ nome: 'X', info: INFO })).toThrow();
  });
});

it('nomes derivados e vpn_info inválido', () => {
  expect(regrasDaVpn('X')).toEqual(['X_OUT', 'X_IN']);
  expect([vpnDaRegra('X_OUT'), vpnDaRegra('x_y_in'), vpnDaRegra('_IN'), vpnDaRegra('X_OUTRO')]).toEqual([
    'X',
    'x_y',
    null,
    null,
  ]);
  expect([null, '', '{', '[]', '1'].map(lerVpnInfo)).toEqual([null, null, null, null, null]);
});
