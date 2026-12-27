import { describe, expect, it } from 'vitest';
import appPtBR from '@/i18n/dicionarios/pt-BR/app';
import appEn from '@/i18n/dicionarios/en/app';
import { criarT } from '@/i18n/traduzir';
import { gruposDaVpn } from './vpn-detalhe';

const tPt = criarT({ dicionario: appPtBR, locale: 'pt-BR' });
const TASK = {
  type: 'vpn',
  nome: 'VPN-SP',
  localidade: 'Matriz',
  descricao: 'Filial',
  observacao: null,
  vpnInfo: {
    wan: { interface: 'wan1', zona: 'virtual-wan-link', ip: '200.1.1.2' },
    peer: '198.51.100.7',
    interfaceLocal: 'lan',
    servicos: ['ALL'],
    gerarRegras: true,
    redesLocais: ['LAN'],
    redesRemotas: ['GRP'],
    cidrLocais: ['10.0.0.0/24'],
    cidrRemotas: ['172.20.0.0/16', '172.30.1.0/24'],
    ike: 2,
    dpd: 'on-idle',
    seletores: 'todos',
    fase1: { proposta: 'aes256-sha256', dh: 14, keylife: 86400 },
    fase2: { proposta: 'aes256-sha256', pfs: true, dh: 19, keylife: 43200 },
  },
};
const comInfo = (mudancas) => ({ ...TASK, vpnInfo: { ...TASK.vpnInfo, ...mudancas } });
const resumo = (task, t = tPt) =>
  Object.fromEntries(
    gruposDaVpn(task, t).map((g) => [g.chave, Object.fromEntries(g.campos.map((c) => [c.key, c.value]))])
  );

describe('gruposDaVpn', () => {
  it('os cinco grupos, com nome e CIDR das redes e sem os campos vazios', () => {
    expect(gruposDaVpn(TASK, tPt).map((g) => g.titulo)).toEqual([
      'Identificação',
      'Lado local',
      'Lado remoto',
      'Criptografia',
      'Regras de firewall',
    ]);
    expect(resumo(TASK)).toEqual({
      identificacao: { nome: 'VPN-SP', localidade: 'Matriz', descricao: 'Filial' },
      local: {
        wan: 'wan1 · SD-WAN: virtual-wan-link · 200.1.1.2',
        redesLocais: ['LAN'],
        cidrLocais: ['10.0.0.0/24'],
      },
      remoto: {
        peer: '198.51.100.7',
        redesRemotas: ['GRP'],
        cidrRemotas: ['172.20.0.0/16', '172.30.1.0/24'],
      },
      cripto: {
        ike: '2',
        dpd: 'on-idle',
        fase1: 'aes256-sha256 · DH 14 · 86400 s',
        fase2: 'aes256-sha256 · PFS DH 19 · 43200 s',
        seletores: 'Qualquer rede (0.0.0.0/0)',
      },
      regras: { regras: ['VPN-SP_OUT', 'VPN-SP_IN'], interfaceLocal: 'lan', servicos: ['ALL'] },
    });
  });

  it('IKEv1, sem PFS, WAN sem IP, seletores específicos e sem regras', () => {
    const r = resumo(
      comInfo({
        ike: 1,
        seletores: 'especificos',
        gerarRegras: false,
        interfaceLocal: null,
        servicos: [],
        wan: { interface: 'wan2', zona: 'virtual-wan-link', ip: null },
        fase2: { proposta: 'aes128-sha256', pfs: false, dh: null, keylife: 3600 },
      })
    );
    expect(r.cripto).toMatchObject({
      ike: '1 (main mode)',
      fase2: 'aes128-sha256 · sem PFS · 3600 s',
      seletores: 'Redes escolhidas',
    });
    expect(r.local.wan).toBe('wan2 · SD-WAN: virtual-wan-link');
    expect(Object.keys(r.regras)).toEqual(['regras']);
    expect(r.regras.regras).toMatch(/^Não geradas/);
  });

  it('todos os rótulos existem em inglês', () => {
    const tEn = criarT({ dicionario: appEn, locale: 'en-US' });
    expect(JSON.stringify(gruposDaVpn(TASK, tEn))).not.toContain('tarefas.');
  });
});
