import { describe, expect, it } from 'vitest';
import { scriptToText } from '../../src/features/tarefas/script-to-text.js';
import { buildObjetoScriptHtml, buildPolicyScriptHtml } from './__fixtures__/script-html-legado.js';
import {
  buildObjetoScript,
  buildPolicyScript,
  cleanAlias,
  comentarioComMarcador,
  escapeFortiValue,
  faixasDoServico,
  MARCADOR,
  MAX_COMENTARIO_FORTIOS_OBJETO,
  MAX_COMENTARIO_FORTIOS_REGRA,
  MAX_COMENTARIO_OBJETO,
  MAX_COMENTARIO_REGRA,
  separarLista,
} from './script.js';

/*
 * Contrato do formato FortiOS.
 * 1. Os snapshots HTML (describe "...Html") travam a referência legada (__fixtures__/script-html-legado.js),
 *    conferida na fase 1 contra os handlers antigos.
 * 2. A equivalência garante que o gerador novo (texto puro) produz exatamente o que o admin copiava antes
 *    (scriptToText do HTML), em todos esses casos.
 * 3. Os casos de escape só existem no gerador novo.
 * 4. Auditoria (020): todo script novo leva `set comment` com o marcador `ISendIt#<nº>` no fim. A equivalência compara
 *    com o legado + o marcador (`legadoComMarcador`); o fixture legado não muda.
 */

/** Número de chamado dos casos (o marcador de todos os scripts abaixo). */
const N = 7;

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
  numeroChamado: N,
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
  ip: { formType: 'ip', nomeObj: 'SRV_ERP', ip: '10.20.0.15', masc: '/32', desc: '', numeroChamado: N },
  'ip com comentário': {
    formType: 'ip',
    nomeObj: 'REDE',
    ip: '10.0.0.0',
    masc: '/24',
    desc: 'Rede interna',
    numeroChamado: N,
  },
  fqdn: { formType: 'fqdn', nomeObj: 'SITE', fqdn: 'portal.exemplo.com.br', desc: '', numeroChamado: N },
  'addressGroup (começa com quebra de linha, como antes)': {
    formType: 'addressGroup',
    nomeObj: 'GRP_SERVIDORES',
    membros: 'SRV_ERP, SITE',
    desc: 'Servidores',
    numeroChamado: N,
  },
};

/**
 * O texto do legado com o marcador da auditoria (020): o `set comment "x"` vira `set comment "x | ISendIt#N"`; sem
 * comentário, entra `set comment "ISendIt#N"` antes do `next`. Os casos não têm aspas nem barra (o legado não escapava).
 */
function legadoComMarcador(texto, numero) {
  const linhas = texto.split('\n');
  const i = linhas.findIndex((l) => /^ {4}set comment "/.test(l));
  if (i >= 0) linhas[i] = linhas[i].replace(/"$/, ` | ${MARCADOR}${numero}"`);
  else linhas.splice(linhas.indexOf('next'), 0, `    set comment "${MARCADOR}${numero}"`);
  return linhas.join('\n');
}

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
  // Ajuste de log e status: as linhas `set logtraffic` e `set status` são novas (sempre presentes, depois de `set nat`);
  // fora elas, o texto é o do gerador legado.
  const semLogEStatus = (script) =>
    script
      .split('\n')
      .filter((l) => l !== '    set logtraffic utm' && l !== '    set status enable')
      .join('\n');

  it.each(Object.entries(CASOS_REGRA))('regra: %s', (_nome, dto) => {
    const script = buildPolicyScript(dto);
    expect(script).toContain('    set logtraffic utm\n    set status enable');
    expect(semLogEStatus(script)).toBe(legadoComMarcador(scriptToText(buildPolicyScriptHtml(dto)), N));
  });

  it.each(Object.entries(CASOS_OBJETO))('objeto: %s', (_nome, dto) => {
    expect(buildObjetoScript(dto)).toBe(legadoComMarcador(scriptToText(buildObjetoScriptHtml(dto)), N));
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
          set logtraffic utm
          set status enable
          set comment "ISendIt#7"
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
          set logtraffic utm
          set status enable
          set comment "ISendIt#7"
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
          set comment "Servidores | ISendIt#7"
      next
      end"
    `);
  });

  it('ip e fqdn', () => {
    expect(buildObjetoScript(CASOS_OBJETO.ip)).toMatchInlineSnapshot(`
      "config firewall address
          edit "SRV_ERP"
          set subnet "10.20.0.15/32"
          set comment "ISendIt#7"
      next
      end"
    `);
    expect(buildObjetoScript({ ...CASOS_OBJETO.fqdn, nomeObj: 'a\\b' })).toContain('edit "a\\\\b"');
  });

  it('tipo desconhecido = vazio', () => {
    expect(buildObjetoScript({ formType: 'x', numeroChamado: N })).toBe('');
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

for (const dto of Object.values(CASOS_T0)) dto.numeroChamado = N;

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
    expect(scripts[0]).toContain('set comment "fim\\" set type ipmask | ISendIt#7"');
    expect(scripts[1]).toContain('edit "x\\" set protocol IP \\""');
    expect(scripts[1]).toContain('set comment "c\\\\ | ISendIt#7"');
    expect(scripts[2]).toContain('set member "A\\"B" "C\\\\D"');
    expect(scripts[2]).toContain('set comment "\\" | ISendIt#7"');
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

/* T1: perfis de segurança na policy. Os snapshots acima (regra sem perfis) não mudam. */
const regraT1 = {
  ...regraBase,
  action: 'accept',
  nat: 'enable',
  objetouser: 'joao',
  objetogrupo: 'GRP_TI',
  desc: 'Com perfis',
};

const CASOS_PERFIS = {
  'individual com todos (flow)': {
    tipo: 'individual',
    inspecao: 'flow',
    ssl: 'certificate-inspection',
    av: 'default',
    web: 'default',
    dns: 'default',
    app: 'default',
    ips: 'default',
  },
  'individual com alguns (só as linhas escolhidas)': {
    tipo: 'individual',
    inspecao: 'flow',
    ssl: 'certificate-inspection',
    app: 'APP_BLOQUEIO',
    ips: 'IPS_SERVIDORES',
  },
  'individual proxy': { tipo: 'individual', inspecao: 'proxy', ssl: 'SSL_CUSTOM', av: 'AV_PROXY', web: 'WF_PROXY' },
  'profile group': { tipo: 'grupo', grupo: 'PG_PADRAO' },
};

describe('buildPolicyScript (log e status da regra)', () => {
  const base = CASOS_REGRA['accept com NAT'];
  it.each([
    ['log desligado, habilitada (padrão)', {}, 'utm', 'enable'],
    ['log desligado, habilitada (explícito)', { logTodo: false, habilitada: true }, 'utm', 'enable'],
    ['log ligado, habilitada', { logTodo: true, habilitada: true }, 'all', 'enable'],
    ['log desligado, desabilitada', { logTodo: false, habilitada: false }, 'utm', 'disable'],
    ['log ligado, desabilitada', { logTodo: true, habilitada: false }, 'all', 'disable'],
  ])('%s', (_caso, extra, log, status) => {
    const linhas = buildPolicyScript({ ...base, ...extra }).split('\n');
    // As duas linhas sempre aparecem, uma vez cada, dentro do edit, depois de set nat e antes de set comment.
    expect(linhas.filter((l) => l.includes('set logtraffic'))).toEqual([`    set logtraffic ${log}`]);
    expect(linhas.filter((l) => l.includes('set status'))).toEqual([`    set status ${status}`]);
    const i = linhas.indexOf(`    set logtraffic ${log}`);
    expect(linhas[i - 1]).toMatch(/set nat/);
    expect(linhas[i + 1]).toBe(`    set status ${status}`);
    expect(linhas.indexOf('    edit 0')).toBeLessThan(i);
    expect(linhas.indexOf('next')).toBeGreaterThan(i + 1);
  });

  it('deny também leva as duas linhas (sem set nat)', () => {
    const script = buildPolicyScript({ ...CASOS_REGRA['deny não tem set nat'], logTodo: true, habilitada: false });
    expect(script).toContain('    set action "deny"');
    expect(script).toContain('    set logtraffic all\n    set status disable');
  });

  it('as quatro combinações (snapshot)', () => {
    const combinacoes = [false, true].flatMap((logTodo) =>
      [true, false].map((habilitada) => ({ logTodo, habilitada }))
    );
    expect(
      Object.fromEntries(combinacoes.map((c) => [JSON.stringify(c), buildPolicyScript({ ...base, ...c })]))
    ).toMatchSnapshot();
  });
});

describe('buildPolicyScript (T1, perfis de segurança)', () => {
  it.each(Object.entries(CASOS_PERFIS))('%s', (_nome, perfis) => {
    expect(buildPolicyScript({ ...regraT1, perfis })).toMatchSnapshot();
  });

  it('as linhas entram depois de set users/groups e antes de set nat, na ordem da especificação', () => {
    const linhas = buildPolicyScript({ ...regraT1, perfis: CASOS_PERFIS['individual com todos (flow)'] })
      .split('\n')
      .map((l) => l.trim());
    const i = (prefixo) => linhas.findIndex((l) => l.startsWith(prefixo));
    const ordem = [
      'set users',
      'set utm-status enable',
      'set inspection-mode flow',
      'set ssl-ssh-profile',
      'set av-profile',
      'set webfilter-profile',
      'set dnsfilter-profile',
      'set application-list',
      'set ips-sensor',
      'set nat',
    ].map(i);
    expect(ordem.every((pos) => pos >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(i('set groups')).toBeLessThan(i('set utm-status'));
  });

  it('individual com alguns: só as linhas dos perfis escolhidos', () => {
    const script = buildPolicyScript({
      ...regraT1,
      perfis: CASOS_PERFIS['individual com alguns (só as linhas escolhidas)'],
    });
    expect(script).toContain('set application-list "APP_BLOQUEIO"');
    expect(script).toContain('set ips-sensor "IPS_SERVIDORES"');
    for (const ausente of ['av-profile', 'webfilter-profile', 'dnsfilter-profile'])
      expect(script).not.toContain(ausente);
  });

  it('profile group: sem inspection-mode nem ssl-ssh-profile', () => {
    const script = buildPolicyScript({ ...regraT1, perfis: CASOS_PERFIS['profile group'] });
    expect(script).toContain(
      '    set utm-status enable\n    set profile-type group\n    set profile-group "PG_PADRAO"'
    );
    expect(script).not.toContain('inspection-mode');
    expect(script).not.toContain('ssl-ssh-profile');
  });

  it('valores com aspas e barra invertida ficam escapados', () => {
    const script = buildPolicyScript({
      ...regraT1,
      perfis: { tipo: 'individual', inspecao: 'flow', ssl: 'a"b', av: 'c\\d" set action deny "' },
    });
    expect(script).toContain('set ssl-ssh-profile "a\\"b"');
    expect(script).toContain('set av-profile "c\\\\d\\" set action deny \\""');
    expect(buildPolicyScript({ ...regraT1, perfis: { tipo: 'grupo', grupo: 'G"1' } })).toContain(
      'set profile-group "G\\"1"'
    );
  });

  it('sem perfis (ausente ou null) o script é o de antes; deny nunca leva perfis', () => {
    const { objetouser: _u, objetogrupo: _g, desc: _d, ...base } = regraT1;
    const semPerfis = buildPolicyScript({ ...base, objetouser: '', objetogrupo: '', desc: '' });
    expect(buildPolicyScript({ ...base, objetouser: '', objetogrupo: '', desc: '', perfis: null })).toBe(semPerfis);
    expect(semPerfis).not.toContain('utm-status');
    const deny = buildPolicyScript({ ...regraT1, action: 'deny', perfis: CASOS_PERFIS['profile group'] });
    expect(deny).not.toContain('utm-status');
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

/* Auditoria (020): marcador ISendIt#<nº> no comentário de todo script. */
describe('marcador de auditoria (020)', () => {
  const comentarioDe = (script) => script.split('\n').filter((l) => l.startsWith('    set comment '));

  it('comentarioComMarcador: só o marcador sem texto; texto | marcador com', () => {
    expect(comentarioComMarcador('', 124)).toBe('ISendIt#124');
    expect(comentarioComMarcador('   ', 124)).toBe('ISendIt#124');
    expect(comentarioComMarcador(null, 1)).toBe('ISendIt#1');
    expect(comentarioComMarcador('  Liberar acesso ao ERP ', 123)).toBe('Liberar acesso ao ERP | ISendIt#123');
    expect(MARCADOR).toBe('ISendIt#');
  });

  it('regra com comentário: set comment "Liberar acesso ao ERP | ISendIt#123", último set antes do next', () => {
    const linhas = buildPolicyScript({
      ...CASOS_REGRA['accept com NAT'],
      desc: 'Liberar acesso ao ERP',
      numeroChamado: 123,
    }).split('\n');
    expect(linhas.filter((l) => l.includes('set comment'))).toEqual([
      '    set comment "Liberar acesso ao ERP | ISendIt#123"',
    ]);
    expect(linhas[linhas.indexOf('next') - 1]).toBe('    set comment "Liberar acesso ao ERP | ISendIt#123"');
  });

  it.each([
    ['accept', CASOS_REGRA['accept com NAT']],
    ['deny', CASOS_REGRA['deny não tem set nat']],
    ['com perfis', { ...regraT1, desc: '', perfis: CASOS_PERFIS['profile group'] }],
  ])('regra %s sem comentário: só o marcador', (_caso, dto) => {
    expect(comentarioDe(buildPolicyScript({ ...dto, numeroChamado: 124 }))).toEqual(['    set comment "ISendIt#124"']);
  });

  const OBJETOS = {
    ip: CASOS_OBJETO.ip,
    fqdn: CASOS_OBJETO.fqdn,
    mac: CASOS_T0['mac (um)'],
    addressGroup: CASOS_OBJETO['addressGroup (começa com quebra de linha, como antes)'],
    'servico TCP': CASOS_T0['serviço TCP com várias faixas'],
    'servico UDP com origem': CASOS_T0['serviço UDP com porta de origem'],
    'servico SCTP': CASOS_T0['serviço SCTP'],
    'servico ICMP': CASOS_T0['serviço ICMP com tipo'],
    'servico IP': CASOS_T0['serviço IP'],
    'servico com vários protocolos': {
      formType: 'servico',
      nomeObj: 'MULTI',
      protocolo: 'TCP',
      linhas: [
        { protocolo: 'TCP', portas: '2222 8443', portaOrigem: '' },
        { protocolo: 'UDP', portas: '53', portaOrigem: '' },
      ],
      desc: '',
    },
    grupoServico: CASOS_T0['grupo de serviços'],
  };

  it.each(Object.entries(OBJETOS))('objeto %s: com e sem comentário', (_tipo, dto) => {
    const sem = buildObjetoScript({ ...dto, desc: '', numeroChamado: 124 }).split('\n');
    expect(sem.filter((l) => l.includes('set comment'))).toEqual(['    set comment "ISendIt#124"']);
    expect(sem[sem.indexOf('next') - 1]).toBe('    set comment "ISendIt#124"');
    const com = buildObjetoScript({ ...dto, desc: 'Pedido do financeiro', numeroChamado: 9 });
    expect(comentarioDe(com)).toEqual(['    set comment "Pedido do financeiro | ISendIt#9"']);
  });

  it('aspas e barra: escape uma vez só, com o marcador intacto no fim', () => {
    const desc = 'a "b" \\c';
    expect(comentarioDe(buildPolicyScript({ ...CASOS_REGRA['accept com NAT'], desc, numeroChamado: 7 }))).toEqual([
      '    set comment "a \\"b\\" \\\\c | ISendIt#7"',
    ]);
    expect(comentarioDe(buildObjetoScript({ ...CASOS_OBJETO.ip, desc, numeroChamado: 7 }))).toEqual([
      '    set comment "a \\"b\\" \\\\c | ISendIt#7"',
    ]);
  });

  it.each([undefined, null, 0, -1, 1.5, '12'])('sem número de chamado válido (%s): erro', (numeroChamado) => {
    expect(() => buildPolicyScript({ ...CASOS_REGRA['accept com NAT'], numeroChamado })).toThrow(/numeroChamado/);
    expect(() => buildObjetoScript({ ...CASOS_OBJETO.ip, numeroChamado })).toThrow(/numeroChamado/);
    expect(() => buildObjetoScript({ ...CASOS_T0['serviço IP'], numeroChamado })).toThrow(/numeroChamado/);
  });

  it('pior caso: o maior texto aceito (contado escapado) + número de 9 dígitos cabe no limite do FortiOS', () => {
    const numero = 999_999_999;
    // A validação conta o tamanho DEPOIS do escape: o maior texto aceito tem `max` caracteres escapados.
    for (const [max, limite] of [
      [MAX_COMENTARIO_REGRA, MAX_COMENTARIO_FORTIOS_REGRA],
      [MAX_COMENTARIO_OBJETO, MAX_COMENTARIO_FORTIOS_OBJETO],
    ]) {
      const metade = Math.floor(max / 2);
      for (const texto of ['x'.repeat(max), '"'.repeat(metade), '\\'.repeat(metade), `${'"'.repeat(metade - 1)}ab`]) {
        expect(escapeFortiValue(texto).length).toBeLessThanOrEqual(max);
        expect(escapeFortiValue(comentarioComMarcador(texto, numero)).length).toBeLessThanOrEqual(limite);
      }
    }
    // Sem contar o escape, o pior caso estouraria (por isso a validação conta o texto escapado).
    expect(escapeFortiValue(comentarioComMarcador('"'.repeat(MAX_COMENTARIO_OBJETO), numero)).length).toBeGreaterThan(
      MAX_COMENTARIO_FORTIOS_OBJETO
    );
  });
});

describe('NAT (023)', () => {
  const REGRA = {
    nomeRegra: 'R',
    interfaceOrigem: 'lan',
    interfaceDestino: 'wan1',
    action: 'accept',
    objetoorigem: 'A',
    objetodestino: 'B',
    porta: 'HTTPS',
    nat: 'enable',
    desc: '',
    numeroChamado: 12,
  };
  const VIP = { extip: '200.1.1.10', mappedip: '10.0.0.5', extintf: 'any', portforward: false };
  const objeto = (formType, dados, extra = {}) =>
    buildObjetoScript({ formType, nomeObj: 'OBJ', desc: 'Pedido', numeroChamado: 12, [formType]: dados, ...extra });

  it('regra com IP pool: ippool e poolname logo depois do set nat', () => {
    expect(buildPolicyScript({ ...REGRA, natPool: 'POOL "A" \\ 1, x' })).toMatchSnapshot();
  });

  it('regra com Central NAT: a mesma regra sem nenhuma linha de NAT', () => {
    const script = buildPolicyScript({ ...REGRA, nat: 'disable', centralNat: true });
    expect(script).toMatchSnapshot();
    expect(script).not.toMatch(/set (nat|ippool|poolname)/);
  });

  it('sem pool e sem Central NAT: igual ao de antes; pool sem nat ou com deny é ignorado', () => {
    const antes = buildPolicyScript(REGRA);
    expect(buildPolicyScript({ ...REGRA, natPool: '', centralNat: false })).toBe(antes);
    for (const extra of [{ nat: 'disable' }, { action: 'deny' }]) {
      expect(buildPolicyScript({ ...REGRA, ...extra, natPool: 'P' })).toBe(buildPolicyScript({ ...REGRA, ...extra }));
    }
  });

  it.each([
    ['VIP sem port forward', 'vip', VIP, {}],
    [
      'VIP com port forward',
      'vip',
      { ...VIP, extintf: 'wan1', portforward: true, protocolo: 'TCP', extport: '443', mappedport: '8443' },
      {},
    ],
    [
      'VIP com faixa UDP',
      'vip',
      { ...VIP, portforward: true, protocolo: 'UDP', extport: '1000-1010', mappedport: '2000-2010' },
      {},
    ],
    ['VIP com aspas e barra', 'vip', { ...VIP, extintf: 'a"b' }, { nomeObj: 'V"1\\', desc: 'diz "oi" \\' }],
    ['IP pool overload', 'ippool', { tipo: 'overload', inicio: '200.1.1.20', fim: '200.1.1.30' }, {}],
    [
      'IP pool one-to-one com aspas e barra',
      'ippool',
      { tipo: 'one-to-one', inicio: '200.1.1.20', fim: '200.1.1.20' },
      { nomeObj: 'P"1\\', desc: 'diz "oi" \\' },
    ],
  ])('%s', (_nome, formType, dados, extra) => {
    expect(objeto(formType, dados, extra)).toMatchSnapshot();
  });
});
