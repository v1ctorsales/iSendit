import { describe, expect, it } from 'vitest';
import { scriptToText } from '../../src/features/tarefas/script-to-text.js';
import { buildObjetoScriptHtml, buildPolicyScriptHtml } from './__fixtures__/script-html-legado.js';
import { buildObjetoScript, buildPolicyScript, cleanAlias, escapeFortiValue, separarLista } from './script.js';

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
