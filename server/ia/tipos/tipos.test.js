/*
 * O contrato de todo tipo do registro (server/ia/tipos/index.js), e o que cada linha de `objeto` e `vpn` devolve. Provedor
 * falso: nenhuma chamada externa.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { ia } = vi.hoisted(() => ({ ia: { recebidos: [], responder: null } }));
vi.mock('../provedor.js', () => ({
  provedorAtivo: () => null,
  interpretar: async (pedido) => {
    ia.recebidos.push(pedido);
    return { dados: ia.responder(pedido), tokensEntrada: 1, tokensSaida: 1 };
  },
}));

import { INITIAL as OBJETO_INICIAL } from '@/features/objetos/objeto-estado';
import { INITIAL as REGRA_INICIAL } from '@/features/regras/regra-estado';
import { POOL_INICIAL, VIP_INICIAL } from '@/lib/nat';
import { VPN_INICIAL, wansDaLocalidade as wansDaTela } from '@/lib/vpn';
import { CASOS } from '../../../scripts/avaliar-ia-casos.mjs';
import { wansDaLocalidade } from '../../fortios/vpn.js';
import { esquemaJson } from '../comum.js';
import { ESQUEMAS, SISTEMAS } from '../interpretar.js';
import { prepararNomes } from '../mascarar.js';
import { CONTEUDO_NOVO, processar } from '../motor.js';
import { ehTipo, IDS, palpite, TIPOS } from './index.js';

const o = (nome, info = null, categoria = 'endereco') => ({ nome, info, categoria, origem: 'import' });
const sub = (nome, ip, mascara = '255.255.255.255') => o(nome, `set subnet ${ip} ${mascara}`);
const i = (nome, extra) => ({ nome, alias: null, tipo: 'interface', membros: [], detalhes: null, ...extra });
const INVENTARIO = {
  interfaces: [
    i('SDWAN', {
      tipo: 'sdwan',
      membros: ['port8', 'port9', 'TUN-SP'],
      detalhes: {
        port8: { alias: 'LINK_FIBRA', ip: '203.0.113.2', tunel: false },
        port9: { alias: null, ip: null, tunel: false },
        'TUN-SP': { alias: null, ip: null, tunel: true },
      },
    }),
    i('DMZ', { tipo: 'zona', membros: ['port5'] }),
    i('port3', { alias: 'Rede Interna' }),
    i('TUN-SP', { tipo: 'vpn' }),
  ],
  objetos: [
    o('all'),
    sub('SRV-ERP', '10.0.0.5'),
    sub('SRV-LOJA-1', '10.0.0.6'),
    sub('SRV-LOJA-2', '10.0.0.7'),
    sub('REDE-LAN', '10.10.0.0', '255.255.255.0'),
    o('GRP-REDES', 'set member REDE-LAN', 'grupo_endereco'),
    o('GRP-MISTO', 'set member REDE-LAN, SITE', 'grupo_endereco'),
    o('SITE', 'set fqdn "app.exemplo.com"'),
    o('IMPRESSORA', 'set macaddr "00:11:22:33:44:55"'),
    o('ALL', 'IP', 'servico'),
    o('HTTPS', 'TCP 443', 'servico'),
    o('WEB', 'TCP 80 443', 'servico'),
    o('DNS', 'TCP 53 · UDP 53', 'servico'),
    o('PING', 'ICMP tipo 8', 'servico'),
    o('GRE', 'IP 47', 'servico'),
  ],
};
const APELIDOS = [{ id: 1, tipo: 'endereco', termo: 'matriz', alvo: 'REDE-LAN' }];
const CONTEXTO = { inventario: INVENTARIO, apelidos: APELIDOS, centralNat: false };

const VAZIOS = { string: '', array: [], boolean: false, enum: '' };
const vazia = (id) => ({
  ...Object.fromEntries(Object.entries(ESQUEMAS[id].shape).map(([campo, z]) => [campo, VAZIOS[z.def.type]])),
  tipo: id,
  assunto_fora: 'nenhum',
});
const ler = (id, campos, { anterior = null, ...contexto } = {}) =>
  TIPOS[id].resolver({ ...vazia(id), ...campos }, anterior && { ...vazia(id), ...anterior }, {
    ...CONTEXTO,
    ...contexto,
  });
const de = (r, campo) => r.mudancas.find((m) => m.campo === campo);

beforeEach(() => {
  ia.recebidos = [];
});

/* ------------------------------------------------------------------ */
/* Contrato                                                            */
/* ------------------------------------------------------------------ */

const chaves = (inicial, prefixo = '') => Object.keys(inicial).map((k) => prefixo + k);
const CAMPOS_DA_TELA = {
  regra: chaves(REGRA_INICIAL),
  objeto: [...chaves(OBJETO_INICIAL), ...chaves(VIP_INICIAL, 'vip.'), ...chaves(POOL_INICIAL, 'ippool.')],
  vpn: chaves(VPN_INICIAL),
};

it('ids únicos, e a regra é o padrão', () => {
  expect(IDS).toEqual(['regra', 'objeto', 'vpn']);
  for (const id of IDS) expect(TIPOS[id].id).toBe(id);
  expect(['constructor', 'toString', null, 'x'].some(ehTipo)).toBe(false);
});

describe.each(IDS)('contrato: %s', (id) => {
  const tipo = TIPOS[id];

  it('exporta tudo, com o bloco dentro do tamanho e dois exemplos em JSON válido', () => {
    expect(tipo.resumo.length).toBeGreaterThan(20);
    expect(tipo.pistas.every((p) => p instanceof RegExp && !p.global)).toBe(true);
    const palavras = `${tipo.instrucoes} ${tipo.exemplos}`.split(/\s+/).length;
    expect(palavras).toBeLessThanOrEqual(250);
    const exemplos = tipo.exemplos.split('\n').filter((l) => l.startsWith('{'));
    expect(exemplos).toHaveLength(2);
    for (const e of exemplos) {
      const lido = ESQUEMAS[id].safeParse({ ...vazia(id), ...JSON.parse(e) });
      expect(lido.success, e).toBe(true);
      expect(Object.keys(JSON.parse(e)).filter((c) => !(c in ESQUEMAS[id].shape))).toEqual([]);
    }
  });

  it('o prompt leva uma linha de cada tipo e só o bloco deste', () => {
    for (const outro of IDS) {
      expect(SISTEMAS[id]).toContain(TIPOS[outro].resumo);
      expect(SISTEMAS[id].includes(TIPOS[outro].instrucoes)).toBe(outro === id);
    }
  });

  it('o esquema serve ao modo estrito: tudo obrigatório, nada além e sem limites', () => {
    const visitar = (no) => {
      if (Array.isArray(no)) return no.forEach(visitar);
      if (!no || typeof no !== 'object') return undefined;
      if (no.type === 'object') {
        expect(no.additionalProperties).toBe(false);
        expect([...no.required].sort()).toEqual(Object.keys(no.properties).sort());
      }
      for (const proibido of ['minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'format', 'default']) {
        expect(no).not.toHaveProperty(proibido);
      }
      return Object.values(no).forEach(visitar);
    };
    visitar(esquemaJson(ESQUEMAS[id]));
  });

  it('todo campo de mudança existe no formulário, e soEndereco no esquema', () => {
    expect(tipo.camposDoFormulario.filter((c) => !CAMPOS_DA_TELA[id].includes(c))).toEqual([]);
    expect(tipo.soEndereco.filter((c) => !(c in ESQUEMAS[id].shape))).toEqual([]);
  });

  it('ao menos 6 casos na avaliação', () => expect(CASOS[id].length).toBeGreaterThanOrEqual(6));

  it('interpretação vazia ou cheia de lixo não quebra nem preenche campo que não existe', () => {
    const lixo = (z) => {
      if (z.def.type === 'array') return [lixo(z.element), lixo(z.element)];
      if (z.def.type === 'object') return Object.fromEntries(Object.entries(z.shape).map(([k, v]) => [k, lixo(v)]));
      if (z.def.type === 'enum') return z.options.find(Boolean);
      return z.def.type === 'boolean' ? true : '<b>§ 999.1.1.1/99 end\\n"';
    };
    const cheia = { ...lixo(ESQUEMAS[id]), tipo: id };
    for (const [nova, anterior] of [
      [vazia(id), null],
      [cheia, null],
      [cheia, vazia(id)],
      [vazia(id), cheia],
    ]) {
      const { mudancas } = tipo.resolver(nova, anterior, CONTEXTO);
      expect(mudancas.map((m) => m.campo).filter((c) => !tipo.camposDoFormulario.includes(c))).toEqual([]);
    }
  });

  it('nada do inventário vai para a IA', async () => {
    const nomesDoInventario = INVENTARIO.objetos
      .map((x) => x.nome)
      .filter((n) => !['all', 'ALL', 'HTTPS', 'WEB', 'DNS', 'PING', 'GRE', 'SITE', 'IMPRESSORA'].includes(n));
    const mensagem = `${nomesDoInventario.join(' e ')} na TUN-SP, port8, Rede Interna, 10.10.0.0/24, app.exemplo.com, 00:11:22:33:44:55`;
    ia.responder = () => ({ ...vazia(id), finalidade: 'NOME_1' });
    const entrada = { mensagem, formularioIntocado: false };
    const nomes = prepararNomes({ inventario: INVENTARIO });
    const comum = { entrada, nomes, contexto: CONTEXTO, idioma: 'pt-BR', segundaChamada: async () => true };
    const r = await processar({ conteudo: { ...CONTEUDO_NOVO, tipo: id }, ...comum });
    await processar({ conteudo: r.conteudo, ...comum });
    const enviado = JSON.stringify(ia.recebidos.map((p) => p.mensagem));
    expect(ia.recebidos).toHaveLength(2);
    const proibidos = [
      ...nomesDoInventario,
      'TUN-SP',
      'port8',
      'Rede Interna',
      'LINK_FIBRA',
      '10.10.0',
      'exemplo.com',
      '00:11',
    ];
    expect(proibidos.filter((p) => enviado.includes(p))).toEqual([]);
  });
});

it('palpite: uma pista decide; empate ou nenhuma = regra', () => {
  expect(palpite('fecha uma VPN IPsec com o IP_1')).toBe('vpn');
  expect(palpite('cadastra um grupo com o NOME_1')).toBe('objeto');
  expect(palpite('preciso de ajuda')).toBe('regra');
});

/* ------------------------------------------------------------------ */
/* Objeto                                                              */
/* ------------------------------------------------------------------ */

describe('objeto: classe', () => {
  it.each([
    ['a da IA, se os dados combinam', { classe: 'ip', enderecos: ['10.1.1.1'] }, 'ip'],
    ['incompatível: a dos dados', { classe: 'ip', dominio: 'x.exemplo.com' }, 'fqdn'],
    ['vazia: a única que serve', { dominio: 'x.exemplo.com' }, 'fqdn'],
    ['faixa é IP pool', { enderecos: ['10.1.1.1-10.1.1.9'] }, 'ippool'],
    ['grupo com endereços soltos', { classe: 'addressGroup', enderecos: ['10.0.0.5'] }, 'addressGroup'],
  ])('%s', (_n, campos, classe) =>
    expect(de(ler('objeto', campos), 'tipo')).toMatchObject({ situacao: 'valor', valor: classe })
  );

  it('mais de uma serve: escolher, só entre elas; nada dito: as oito', () => {
    const duas = de(ler('objeto', { enderecos: ['10.1.1.1'], macs: ['00:11:22:33:44:66'] }), 'tipo');
    expect(duas).toMatchObject({ situacao: 'escolher', opcoes: [{ valor: 'ip' }, { valor: 'mac' }], total: 2 });
    expect(de(ler('objeto', {}), 'tipo').opcoes).toHaveLength(8);
  });
});

describe('objeto: valores', () => {
  const ip = (termo, extra) => de(ler('objeto', { classe: 'ip', enderecos: [termo] }, extra), 'ip');

  it.each([
    ['10.0.5.0/24', { ip: '10.0.5.0', masc: '/24' }],
    ['10.0.5.0 255.255.255.0', { ip: '10.0.5.0', masc: '/24' }],
    ['10.0.5.0/255.255.255.0', { ip: '10.0.5.0', masc: '/24' }],
    ['10.0.5.0 máscara 255.255.255.0', { ip: '10.0.5.0', masc: '/24' }],
    ['10.0.5.9/24', { ip: '10.0.5.0', masc: '/24' }],
  ])('rede %s', (termo, valor) => {
    const m = ip(termo);
    expect(m).toMatchObject({ situacao: 'valor', valor });
    expect(m).not.toHaveProperty('via');
  });

  it('sem máscara é /32 e avisa; inválido não preenche; faixa não é um IP', () => {
    expect(ip('10.0.5.7')).toMatchObject({
      situacao: 'valor',
      valor: { ip: '10.0.5.7', masc: '/32' },
      via: 'sem_mascara',
    });
    expect(ip('10.0.0.999')).toEqual({ campo: 'ip', termo: '10.0.0.999', situacao: 'valor_invalido', motivo: 'ip' });
    expect(ip('10.0.0.1-10.0.0.9')).toMatchObject({ situacao: 'nao_suportado' });
  });

  it('vários IPs: o primeiro, e avisa que são vários pedidos', () => {
    const r = ler('objeto', { classe: 'ip', enderecos: ['10.1.1.1', '10.1.1.2'] });
    expect(de(r, 'ip').valor.ip).toBe('10.1.1.1');
    expect(r.variosPedidos).toBe(true);
  });

  it('já existe igual: rede, domínio, MAC e serviço com exatamente as mesmas portas', () => {
    expect(ip('10.10.0.0/24').jaExiste).toBe('REDE-LAN');
    expect(ip('10.10.0.0/25')).not.toHaveProperty('jaExiste');
    expect(de(ler('objeto', { dominio: 'APP.exemplo.com' }), 'fqdn').jaExiste).toBe('SITE');
    expect(de(ler('objeto', { macs: ['00-11-22-33-44-55'] }), 'macs')).toMatchObject({
      valor: ['00:11:22:33:44:55'],
      jaExiste: 'IMPRESSORA',
    });
    const web = (...portas) =>
      de(
        ler('objeto', { servicos: portas.map((porta) => ({ protocolo: 'TCP', porta, porta_origem: '' })) }),
        'linhasServico'
      );
    expect(web('443', '80').jaExiste).toBe('WEB');
    expect(web('80')).not.toHaveProperty('jaExiste');
  });

  it('nome: como a pessoa escreveu; não dito, não aparece; longo demais não preenche', () => {
    expect(de(ler('objeto', { nome: 'Srv Novo' }), 'nomeObj').valor).toBe('Srv Novo');
    expect(de(ler('objeto', { classe: 'ip' }), 'nomeObj')).toBeUndefined();
    expect(de(ler('objeto', { nome: 'x'.repeat(80) }), 'nomeObj')).toMatchObject({ situacao: 'valor_invalido' });
  });
});

describe('objeto: serviço', () => {
  const s = (protocolo, porta, porta_origem = '') => ({ protocolo, porta, porta_origem });
  const servico = (...servicos) => ler('objeto', { classe: 'servico', servicos });

  it('linhas no formato do formulário', () => {
    const r = servico(s('TCP', '8443', '1024-65535'), s('UDP', '53, 54'));
    expect(de(r, 'tipoServico').valor).toBe('portas');
    expect(de(r, 'linhasServico').valor).toEqual([
      { protocolo: 'TCP', portas: '8443', portaOrigem: '1024-65535' },
      { protocolo: 'UDP', portas: '53 54', portaOrigem: '' },
    ]);
  });

  it('porta sem protocolo não é adivinhada: TCP, UDP ou os dois', () => {
    const m = de(servico(s('', '8080')), 'linhasServico');
    expect(m.situacao).toBe('escolher');
    expect(m.opcoes.map((x) => x.nome)).toEqual(['TCP', 'UDP', 'TCP/UDP']);
    expect(m.opcoes[2].valor.map((l) => l.protocolo)).toEqual(['TCP', 'UDP']);
  });

  it('porta que não existe ou repetida: não preenche, com o motivo', () => {
    expect(de(servico(s('TCP', '70000')), 'linhasServico')).toMatchObject({
      situacao: 'valor_invalido',
      motivo: expect.any(String),
    });
    const r = servico(s('TCP', '80'), s('TCP', '80'));
    expect(r.mudancas.filter((m) => m.campo === 'linhasServico').map((m) => m.situacao)).toEqual([
      'valor',
      'valor_invalido',
    ]);
  });

  it('ICMP e IP', () => {
    const ping = ler('objeto', { icmp_tipo: '8' });
    expect([de(ping, 'tipoServico').valor, de(ping, 'icmpTipo')]).toMatchObject([
      'ICMP',
      { valor: '8', jaExiste: 'PING' },
    ]);
    const gre = ler('objeto', { protocolo_numero: '47' });
    expect([de(gre, 'tipoServico').valor, de(gre, 'protocoloNumero')]).toMatchObject([
      'IP',
      { valor: '47', jaExiste: 'GRE' },
    ]);
    expect(de(ler('objeto', { protocolo_numero: '900' }), 'protocoloNumero').situacao).toBe('valor_invalido');
  });
});

describe('objeto: grupos', () => {
  it('cada membro pela busca do inventário; o que falta pode ser pedido', () => {
    const r = ler('objeto', {
      classe: 'addressGroup',
      nome: 'GRP-NOVO',
      membros: ['srv erp', '10.10.0.0/24', 'matriz', 'SRV-NOVO', 'GRP-NOVO', '10.9.9.9'],
    });
    expect(r.mudancas.filter((m) => m.campo === 'membros')).toEqual([
      { campo: 'membros', termo: 'srv erp', situacao: 'preenchido', via: 'nome', nomes: ['SRV-ERP'] },
      { campo: 'membros', termo: '10.10.0.0/24', situacao: 'preenchido', via: 'ip', nomes: ['REDE-LAN'] },
      { campo: 'membros', termo: 'matriz', situacao: 'preenchido', via: 'apelido', nomes: ['REDE-LAN'] },
      { campo: 'membros', termo: 'SRV-NOVO', situacao: 'nao_encontrado', novoObjeto: { tipo: 'ip' } },
      { campo: 'membros', termo: 'GRP-NOVO', situacao: 'valor_invalido', motivo: 'membro_proprio' },
      {
        campo: 'membros',
        termo: '10.9.9.9',
        situacao: 'nao_encontrado',
        novoObjeto: { tipo: 'ip', ip: '10.9.9.9', masc: '/32' },
      },
    ]);
  });

  it('grupo de serviços: só serviços, por nome ou porta', () => {
    const r = ler('objeto', {
      classe: 'grupoServico',
      membros: ['https', 'SRV-ERP'],
      servicos: [{ protocolo: 'UDP', porta: '5060', porta_origem: '' }],
    });
    const membros = r.mudancas.filter((m) => m.campo === 'membros');
    expect(membros.map((m) => m.situacao)).toEqual(['preenchido', 'nao_encontrado', 'nao_encontrado']);
    expect(membros[0].nomes).toEqual(['HTTPS']);
    expect(membros[1].novoObjeto).toEqual({ tipo: 'servico' });
    expect(membros[2].novoObjeto).toMatchObject({ tipo: 'servico', linhas: [{ protocolo: 'UDP', portas: '5060' }] });
  });

  it('segunda mensagem: só o membro novo; o que saiu vai em removidos', () => {
    const anterior = { classe: 'addressGroup', membros: ['SRV-ERP', 'REDE-LAN'] };
    const r = ler('objeto', { classe: 'addressGroup', membros: ['REDE-LAN', 'SITE'] }, { anterior });
    expect(r.mudancas).toMatchObject([{ campo: 'membros', nomes: ['SITE'] }]);
    expect(r.removidos).toEqual([{ campo: 'membros', termo: 'SRV-ERP' }]);
  });
});

describe('objeto: VIP e IP pool', () => {
  const VIP = {
    classe: 'vip',
    ip_externo: '203.0.113.9',
    ip_interno: 'SRV-ERP',
    porta_externa: '8443',
    protocolo_vip: 'TCP',
  };
  const valores = (r) =>
    Object.fromEntries(r.mudancas.filter((m) => m.situacao === 'valor').map((m) => [m.campo, m.valor]));

  it('servidor pelo nome, e a porta interna acompanha a externa', () => {
    const r = ler('objeto', VIP);
    expect(valores(r)).toEqual({
      tipo: 'vip',
      'vip.extip': '203.0.113.9',
      'vip.mappedip': '10.0.0.5',
      'vip.portForward': true,
      'vip.protocolo': 'TCP',
      'vip.extport': '8443',
      'vip.mappedport': '8443',
    });
    expect(de(r, 'vip.mappedport').via).toBe('porta_externa');
    expect(r).not.toHaveProperty('aviso');
  });

  it('interface: escolher só entre as aceitas, nunca a zona', () => {
    const m = de(ler('objeto', VIP), 'vip.extintf');
    expect(m).toMatchObject({ situacao: 'escolher', termo: '' });
    const nomes = m.opcoes.map((x) => x.nome);
    expect(nomes).toEqual(expect.arrayContaining(['any', 'port8', 'port5', 'port3']));
    expect(nomes).not.toEqual(expect.arrayContaining(['SDWAN']));
    expect(nomes).not.toContain('DMZ');
    expect(de(ler('objeto', { ...VIP, interface: 'link fibra' }), 'vip.extintf').nomes).toEqual(['port8']);
  });

  it('protocolo não dito, servidor em dúvida, portas em quantidades diferentes e IP inválido', () => {
    expect(de(ler('objeto', { ...VIP, protocolo_vip: '' }), 'vip.protocolo')).toMatchObject({
      situacao: 'escolher',
      opcoes: [{ valor: 'TCP' }, { valor: 'UDP' }],
    });
    expect(de(ler('objeto', { ...VIP, ip_interno: 'srv loja' }), 'vip.mappedip').opcoes.map((x) => x.valor)).toEqual([
      '10.0.0.6',
      '10.0.0.7',
    ]);
    const faixa = ler('objeto', { ...VIP, porta_externa: '80-90', porta_interna: '8080' });
    expect(de(faixa, 'vip.mappedport')).toMatchObject({ situacao: 'valor_invalido', motivo: 'quantidade' });
    expect(de(ler('objeto', { ...VIP, porta_externa: '70000' }), 'vip.extport').situacao).toBe('valor_invalido');
    expect(de(ler('objeto', { ...VIP, ip_externo: '203.0.113.0/24' }), 'vip.extip').situacao).toBe('valor_invalido');
    expect(de(ler('objeto', { ...VIP, porta_externa: '' }), 'vip.portForward')).toBeUndefined();
  });

  it.each([
    [true, 'central_nat'],
    [null, 'reimportar'],
  ])('Central NAT %s: aviso, sem impedir o preenchimento', (centralNat, motivo) => {
    const r = ler('objeto', VIP, { centralNat });
    expect(r).toMatchObject({ aviso: 'nat_indisponivel', motivo });
    expect(de(r, 'vip.extip').situacao).toBe('valor');
    expect(ler('objeto', { classe: 'ip' }, { centralNat })).not.toHaveProperty('aviso');
  });

  it('IP pool: faixa, tipo e o que o iSendIt não oferece', () => {
    const pool = (faixa, tipo_pool = '') => ler('objeto', { classe: 'ippool', enderecos: [faixa], tipo_pool });
    expect(valores(pool('203.0.113.30-203.0.113.35', 'One to One'))).toMatchObject({
      'ippool.tipo': 'one-to-one',
      'ippool.inicio': '203.0.113.30',
      'ippool.fim': '203.0.113.35',
    });
    expect(de(pool('203.0.113.30', 'port block'), 'ippool.tipo')).toMatchObject({
      situacao: 'nao_suportado',
      opcoes: [{ nome: 'overload' }, { nome: 'one-to-one' }],
    });
    expect(valores(pool('203.0.113.30'))).toMatchObject({ 'ippool.fim': '203.0.113.30' });
    expect(de(pool('203.0.113.0/28'), 'ippool.inicio').situacao).toBe('valor_invalido');
  });
});

/* ------------------------------------------------------------------ */
/* VPN                                                                 */
/* ------------------------------------------------------------------ */

describe('vpn', () => {
  const vpn = (campos, extra) => ler('vpn', campos, extra);

  it('as WANs do servidor são as da tela', () => {
    expect(wansDaLocalidade(INVENTARIO.interfaces)).toEqual(wansDaTela(INVENTARIO.interfaces));
  });

  it('peer: IPv4 público; domínio não é suportado', () => {
    expect(de(vpn({ peer: '198.51.100.7' }), 'peer')).toMatchObject({ situacao: 'valor', valor: '198.51.100.7' });
    for (const peer of ['224.0.0.1', '198.51.100.0/24', '10.0.0.999']) {
      expect(de(vpn({ peer }), 'peer').situacao, peer).toBe('valor_invalido');
    }
    expect(de(vpn({ peer: 'vpn.parceiro.com' }), 'peer').situacao).toBe('nao_suportado');
  });

  it('nome só se passar no formato do FortiGate', () => {
    expect(de(vpn({ nome: 'VPN-SUL' }), 'nome').situacao).toBe('valor');
    for (const nome of ['VPN SUL', 'x'.repeat(16)]) expect(de(vpn({ nome }), 'nome').situacao).toBe('valor_invalido');
  });

  it('redes: só o que serve para VPN; a do outro lado que não existe pode ser pedida', () => {
    const r = vpn({
      redes_locais: ['matriz', 'GRP-REDES'],
      redes_remotas: ['172.20.0.0/24', '172.21.0.0 255.255.0.0', 'rede deles'],
    });
    const redes = (campo) => r.mudancas.filter((m) => m.campo === campo);
    expect(redes('redesLocais').map((m) => m.nomes)).toEqual([['REDE-LAN'], ['GRP-REDES']]);
    expect(redes('redesRemotas').map((m) => [m.situacao, m.novoObjeto])).toEqual([
      ['nao_encontrado', { tipo: 'ip', ip: '172.20.0.0', masc: '/24' }],
      ['nao_encontrado', { tipo: 'ip', ip: '172.21.0.0', masc: '/16' }],
      ['nao_encontrado', { tipo: 'ip' }],
    ]);
  });

  it.each(['*', 'app.exemplo.com', '10.0.0.1-10.0.0.9', '00:11:22:33:44:55'])('rede %s não é suportada', (termo) => {
    expect(de(vpn({ redes_remotas: [termo] }), 'redesRemotas').situacao).toBe('nao_suportado');
  });

  it('FQDN e grupo misto do inventário nunca entram como rede', () => {
    for (const termo of ['SITE', 'GRP-MISTO']) {
      expect(de(vpn({ redes_locais: [termo] }), 'redesLocais').situacao).not.toBe('preenchido');
    }
  });

  it('WAN: por nome, alias ou IP; não dita, escolher mesmo havendo uma só; sem WAN, aviso', () => {
    for (const wan of ['port8', 'link fibra', '203.0.113.2'])
      expect(de(vpn({ wan }), 'wan').nomes, wan).toEqual(['port8']);
    for (const wan of ['TUN-SP', 'port3', 'DMZ', 'any'])
      expect(de(vpn({ wan }), 'wan').situacao, wan).not.toBe('preenchido');
    expect(de(vpn({}), 'wan')).toMatchObject({ situacao: 'escolher', termo: '', total: 2 });
    const com = (interfaces) => vpn({}, { inventario: { ...INVENTARIO, interfaces } });
    expect(de(com([i('S', { tipo: 'sdwan', membros: ['port9'] })]), 'wan')).toMatchObject({
      situacao: 'escolher',
      total: 1,
    });
    expect(com([i('port3')]).aviso).toBe('sem_wan');
    expect(vpn({})).not.toHaveProperty('aviso');
  });

  it('interface local: nunca any; sem regras, nem se pergunta', () => {
    expect(de(vpn({ interface_local: 'rede interna' }), 'interfaceLocal').nomes).toEqual(['port3']);
    expect(de(vpn({ interface_local: 'any' }), 'interfaceLocal').situacao).toBe('nao_suportado');
    expect(JSON.stringify(de(vpn({}), 'interfaceLocal').opcoes)).not.toContain('any');
    const sem = vpn({ gerar_regras: 'nao', servicos: ['HTTPS'] });
    expect(de(sem, 'gerarRegras').valor).toBe(false);
    expect([de(sem, 'interfaceLocal'), de(sem, 'servicos')]).toEqual([undefined, undefined]);
  });

  it('nada dito sobre criptografia: nenhuma mudança', () => {
    const campos = vpn({ peer: '198.51.100.7' }).mudancas.map((m) => m.campo);
    expect(campos.filter((c) => /^(ike|fase|pfs|dpd|seletores)/.test(c))).toEqual([]);
  });

  it('criptografia dita e suportada', () => {
    const r = vpn({
      ...{ ike: 'IKEv2', fase1_proposta: 'AES-256 / SHA-256', fase1_dh: 'modp2048', fase1_tempo: '8h' },
      ...{ fase2_proposta: 'AES256-GCM', fase2_dh: 'Group 20', fase2_tempo: '480 min', pfs: 'sim' },
      ...{ dpd: 'on demand', seletores: 'especificos' },
    });
    const valores = Object.fromEntries(r.mudancas.filter((m) => m.situacao === 'valor').map((m) => [m.campo, m.valor]));
    expect(valores).toEqual({
      ...{ ike: 2, fase1Proposta: 'aes256-sha256', fase1Dh: 14, fase1Keylife: 28800 },
      ...{ fase2Proposta: 'aes256gcm', fase2Dh: 20, fase2Keylife: 28800, pfs: true },
      ...{ dpd: 'on-demand', seletores: 'especificos' },
    });
  });

  it.each([
    ['fase1_proposta', 'fase1Proposta', 'AES-256 / SHA1'],
    ['fase2_proposta', 'fase2Proposta', '3DES-SHA256'],
    ['fase1_dh', 'fase1Dh', 'Group 2'],
    ['fase2_dh', 'fase2Dh', 'DH5'],
    ['dpd', 'dpd', 'periodic'],
    ['ike', 'ike', 'IKEv3'],
  ])('⚠ %s %s fora da lista: não preenche nem vira o padrão', (campo, noForm, termo) => {
    const m = de(vpn({ [campo]: termo }), noForm);
    expect(m).toMatchObject({ situacao: 'nao_suportado', termo });
    expect(m).not.toHaveProperty('valor');
    expect(m.opcoes.length).toBeGreaterThan(1);
  });

  it('GCM com IKEv1: não suportado, e o que já estava preenchido sai', () => {
    const anterior = { fase1_proposta: 'AES256-GCM' };
    expect(de(vpn(anterior), 'fase1Proposta').valor).toBe('aes256gcm');
    const r = vpn({ ...anterior, ike: 'v1' }, { anterior });
    expect(de(r, 'fase1Proposta').situacao).toBe('nao_suportado');
    expect(JSON.stringify(de(r, 'fase1Proposta').opcoes)).not.toContain('gcm');
    expect(r.removidos).toEqual([{ campo: 'fase1Proposta', termo: 'AES256-GCM' }]);
  });

  it('ilegível ou fora do limite: inválido; mais de uma aceita: escolher', () => {
    expect(de(vpn({ fase1_proposta: 'AES-256' }), 'fase1Proposta')).toMatchObject({
      situacao: 'valor_invalido',
      motivo: 'proposta',
    });
    for (const tempo of ['30 s', '30 days', 'longo']) {
      expect(de(vpn({ fase1_tempo: tempo }), 'fase1Keylife').situacao, tempo).toBe('valor_invalido');
    }
    expect(de(vpn({ fase1_dh: '14, 19, 2' }), 'fase1Dh')).toMatchObject({
      situacao: 'escolher',
      opcoes: [{ valor: 14 }, { valor: 19 }],
    });
  });

  it('aos poucos: cada mensagem só traz o que mudou; valor novo toma o lugar do antigo', () => {
    const um = { peer: '198.51.100.7' };
    const r = vpn({ peer: '198.51.100.8', redes_locais: ['REDE-LAN'] }, { anterior: um });
    expect(r.mudancas.filter((m) => m.termo).map((m) => m.campo)).toEqual(['peer', 'redesLocais']);
    expect(r.removidos).toEqual([]);
  });
});
