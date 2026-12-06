import { describe, expect, it } from 'vitest';
import { scriptToText } from '../../src/features/tarefas/script-to-text.js';
import { buildObjetoScriptHtml, buildPolicyScriptHtml } from './__fixtures__/script-html-legado.js';
import {
  buildObjetoScript,
  buildPolicyScript,
  cleanAlias,
  escapeFortiValue,
  faixasDoServico,
  separarLista,
} from './script.js';

/*
 * Contrato do formato FortiOS.
 * 1. Os snapshots HTML (describe "...Html") travam a referência legada (__fixtures__/script-html-legado.js),
 *    conferida na fase 1 contra os handlers antigos.
 * 2. A equivalência garante que o gerador novo (texto puro) produz exatamente o que o admin copiava antes
 *    (scriptToText do HTML), em todos esses casos.
 * 3. Os casos de escape só existem no gerador novo.
 */

const regraBase = {
  nomeRegra: 'FILIAL-RJ-PARA-ERP',
  interfaceOrigem: 'LAN',
  interfaceDestino: 'WAN',
  objetoorigem: 'REDE_FILIAL_RJ',
  objetodestino: 'SRV_ERP',
  porta: 'HTTPS',
  objetogrupo: '',
  objetouser: '',
  desc: '',
};

const { desc: _semDesc, ...regraSemDesc } = regraBase;

const CASOS_REGRA = {
  'accept com NAT': { ...regraBase, action: 'accept', nat: 'enable' },
  'accept sem NAT, com comentário e várias portas/objetos': {
    ...regraBase,
    action: 'accept',
    nat: 'disable',
    objetoorigem: 'REDE_A,REDE_B',
    porta: 'HTTPS,SSH',
    desc: 'Acesso da filial',
  },
  'deny não tem set nat': { ...regraBase, action: 'deny', nat: 'enable' },
  'com users e grupos': {
    ...regraBase,
    action: 'accept',
    nat: 'disable',
    objetouser: 'joao,maria',
    objetogrupo: 'GRP_TI',
  },
  'desc ausente (B8)': { ...regraSemDesc, action: 'accept', nat: 'disable' },
};

const CASOS_OBJETO = {
  ip: { formType: 'ip', nomeObj: 'SRV_ERP', ip: '10.20.0.15', masc: '/32', desc: '' },
  'ip com comentário': { formType: 'ip', nomeObj: 'REDE', ip: '10.0.0.0', masc: '/24', desc: 'Rede interna' },
  fqdn: { formType: 'fqdn', nomeObj: 'SITE', fqdn: 'portal.exemplo.com.br', desc: '' },
  'addressGroup (começa com quebra de linha, como antes)': {
    formType: 'addressGroup',
    nomeObj: 'GRP_SERVIDORES',
    membros: 'SRV_ERP, SITE',
    desc: 'Servidores',
  },
};

describe('buildPolicyScriptHtml', () => {
  it.each(Object.entries(CASOS_REGRA).filter(([nome]) => !nome.startsWith('desc ausente')))('%s', (_nome, dto) => {
    expect(buildPolicyScriptHtml(dto)).toMatchSnapshot();
  });
});

describe('buildObjetoScriptHtml', () => {
  it.each(Object.entries(CASOS_OBJETO))('%s', (_nome, dto) => {
    expect(buildObjetoScriptHtml(dto)).toMatchSnapshot();
  });
});

describe('equivalência: texto novo === scriptToText(HTML legado)', () => {
  it.each(Object.entries(CASOS_REGRA))('regra: %s', (_nome, dto) => {
    expect(buildPolicyScript(dto)).toBe(scriptToText(buildPolicyScriptHtml(dto)));
  });

  it.each(Object.entries(CASOS_OBJETO))('objeto: %s', (_nome, dto) => {
    expect(buildObjetoScript(dto)).toBe(scriptToText(buildObjetoScriptHtml(dto)));
  });
});

describe('buildPolicyScript', () => {
  it('texto puro, indentado com 4 espaços', () => {
    expect(buildPolicyScript(CASOS_REGRA['accept com NAT'])).toMatchInlineSnapshot(`
      "config firewall policy
          edit 0
          set name "FILIAL-RJ-PARA-ERP"
          set srcintf "LAN"
          set dstintf "WAN"
          set action "accept"
          set srcaddr "REDE_FILIAL_RJ"
          set dstaddr "SRV_ERP"
          set schedule "always"
          set service "HTTPS"
          set nat "enable"
      next
      end"
    `);
  });

  it('deny não tem set nat', () => {
    expect(buildPolicyScript(CASOS_REGRA['deny não tem set nat'])).not.toContain('set nat');
  });

  it('nome com aspas gera set name "a\\"b" (S8)', () => {
    const script = buildPolicyScript({ ...CASOS_REGRA['accept com NAT'], nomeRegra: 'a"b' });
    expect(script).toContain('set name "a\\"b"');
  });

  it('aspas e barra invertida em todos os campos ficam dentro da string', () => {
    const script = buildPolicyScript({
      ...regraBase,
      action: 'accept',
      nat: 'disable',
      objetoorigem: 'X" "all',
      porta: 'HTTPS\\',
      desc: 'fim" set action accept',
    });
    expect(script).toContain('set srcaddr "X\\" \\"all"');
    expect(script).toContain('set service "HTTPS\\\\"');
    // Cada linha "set" tem as aspas balanceadas (fora dos escapes): nenhum valor fecha a string antes da hora.
    for (const linha of script.split('\n').filter((l) => l.includes('set '))) {
      const semEscapes = linha.replace(/\\./g, '');
      expect((semEscapes.match(/"/g) ?? []).length % 2).toBe(0);
    }
  });

  it('itens vazios de lista são descartados', () => {
    const script = buildPolicyScript({ ...CASOS_REGRA['accept com NAT'], porta: 'HTTPS,,SSH,' });
    expect(script).toContain('set service "HTTPS" "SSH"');
  });

  // T0 fase 2: nomes do inventário, exatamente como importados (sem MAIÚSCULAS), e zonas pelo nome.
  it('zona SD-WAN e zona em srcintf/dstintf, serviço de caixa mista e grupo de serviço, users e groups', () => {
    expect(
      buildPolicyScript({
        ...regraBase,
        interfaceOrigem: 'SDWAN-INET',
        interfaceDestino: 'ZONA_LAN',
        porta: 'Web-8443,Web Access',
        objetouser: 'joao.silva',
        objetogrupo: 'VPN_USERS,FSSO Grupo',
        action: 'accept',
        nat: 'disable',
      })
    ).toMatchInlineSnapshot(`
      "config firewall policy
          edit 0
          set name "FILIAL-RJ-PARA-ERP"
          set srcintf "SDWAN-INET"
          set dstintf "ZONA_LAN"
          set action "accept"
          set srcaddr "REDE_FILIAL_RJ"
          set dstaddr "SRV_ERP"
          set schedule "always"
          set service "Web-8443" "Web Access"
          set groups "VPN_USERS" "FSSO Grupo"
          set users "joao.silva"
          set nat "disable"
      next
      end"
    `);
  });
});

describe('buildObjetoScript', () => {
  it('address group sem linha em branco inicial', () => {
    expect(buildObjetoScript(CASOS_OBJETO['addressGroup (começa com quebra de linha, como antes)']))
      .toMatchInlineSnapshot(`
      "config firewall addrgrp
          edit "GRP_SERVIDORES"
          set member "SRV_ERP" "SITE"
          set comment "Servidores"
      next
      end"
    `);
  });

  it('ip e fqdn', () => {
    expect(buildObjetoScript(CASOS_OBJETO.ip)).toMatchInlineSnapshot(`
      "config firewall address
          edit "SRV_ERP"
          set subnet "10.20.0.15/32"
      next
      end"
    `);
    expect(buildObjetoScript({ ...CASOS_OBJETO.fqdn, nomeObj: 'a\\b' })).toContain('edit "a\\\\b"');
  });

  it('tipo desconhecido = vazio', () => {
    expect(buildObjetoScript({ formType: 'x' })).toBe('');
  });
});

/*
 * T0 fase 3: MAC, serviço e grupo de serviços. Sem gerador legado (são novos): os snapshots abaixo são o contrato.
 * Os campos chegam como o schema de createObjeto deixa (MACs normalizados, portas separadas por espaço).
 */
const CASOS_T0 = {
  'mac (um)': { formType: 'mac', nomeObj: 'NOTEBOOK_TI', macs: 'aa:bb:cc:dd:ee:ff', desc: '' },
  'mac (vários, com comentário)': {
    formType: 'mac',
    nomeObj: 'IMPRESSORAS',
    macs: '00:11:22:33:44:55, 00:11:22:33:44:66',
    desc: 'Impressoras do andar 2',
  },
  'serviço TCP com várias faixas': {
    formType: 'servico',
    nomeObj: 'APP_WEB',
    protocolo: 'TCP',
    portas: '8443 9000-9100',
    portaOrigem: '',
    desc: 'Aplicação interna',
  },
  'serviço UDP com porta de origem': {
    formType: 'servico',
    nomeObj: 'SYSLOG_ALTO',
    protocolo: 'UDP',
    portas: '514 5514-5520',
    portaOrigem: '1024-2000',
    desc: '',
  },
  'serviço SCTP': { formType: 'servico', nomeObj: 'SIGTRAN', protocolo: 'SCTP', portas: '2905', desc: '' },
  'serviço ICMP com tipo': { formType: 'servico', nomeObj: 'PING_ECHO', protocolo: 'ICMP', icmpTipo: '8', desc: '' },
  'serviço ICMP sem tipo': { formType: 'servico', nomeObj: 'ICMP_TODOS', protocolo: 'ICMP', icmpTipo: '', desc: '' },
  'serviço IP': { formType: 'servico', nomeObj: 'GRE', protocolo: 'IP', protocoloNumero: '47', desc: 'Túneis' },
  'grupo de serviços': {
    formType: 'grupoServico',
    nomeObj: 'WEB_E_DNS',
    membros: 'HTTPS, DNS, Web Access',
    desc: 'Serviços web',
  },
};

describe('buildObjetoScript (T0 fase 3)', () => {
  it.each(Object.entries(CASOS_T0))('%s', (_nome, dto) => {
    expect(buildObjetoScript(dto)).toMatchSnapshot();
  });

  it('aspas e barra invertida no nome, nos membros e no comentário ficam dentro da string (S8)', () => {
    const casos = [
      { ...CASOS_T0['mac (um)'], nomeObj: 'a"b\\c', desc: 'fim" set type ipmask' },
      { ...CASOS_T0['serviço TCP com várias faixas'], nomeObj: 'x" set protocol IP "', desc: 'c\\' },
      { ...CASOS_T0['grupo de serviços'], membros: 'A"B, C\\D', desc: '"' },
    ];
    const scripts = casos.map(buildObjetoScript);
    expect(scripts[0]).toContain('edit "a\\"b\\\\c"');
    expect(scripts[0]).toContain('set comment "fim\\" set type ipmask"');
    expect(scripts[1]).toContain('edit "x\\" set protocol IP \\""');
    expect(scripts[1]).toContain('set comment "c\\\\"');
    expect(scripts[2]).toContain('set member "A\\"B" "C\\\\D"');
    expect(scripts[2]).toContain('set comment "\\""');
    for (const script of scripts) {
      for (const linha of script.split('\n').filter((l) => l.includes('set ') || l.includes('edit '))) {
        const semEscapes = linha.replace(/\\./g, '');
        expect((semEscapes.match(/"/g) ?? []).length % 2).toBe(0);
      }
    }
  });

  it('faixasDoServico: a origem vale para todas as faixas de destino', () => {
    expect(faixasDoServico('8443 9000-9100', '1024-2000')).toBe('8443:1024-2000 9000-9100:1024-2000');
    expect(faixasDoServico('53', '')).toBe('53');
  });
});

describe('auxiliares', () => {
  it('escapeFortiValue', () => {
    expect(escapeFortiValue('a"b\\c')).toBe('a\\"b\\\\c');
    expect(escapeFortiValue(null)).toBe('');
  });

  it('separarLista', () => {
    expect(separarLista(' a , b,, c ')).toEqual(['a', 'b', 'c']);
    expect(separarLista('')).toEqual([]);
  });

  it('cleanAlias remove o sufixo de alias', () => {
    expect(cleanAlias('port1 (alias: WAN1)')).toBe('port1');
    expect(cleanAlias('LAN')).toBe('LAN');
  });
});
