/*
 * NAT (023): importação de VIP, grupo de VIP e IP pool; regra com IP pool, VIP no destino e Central NAT; pedidos de VIP e
 * IP pool; dependências, cascata e cifragem. Supabase falso em memória (importar_config_nat reescrita em JS).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails } = vi.hoisted(() => ({ banco: { atual: null }, emails: [] }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmails: vi.fn(async (lista) => {
    emails.push(...lista);
    return { ids: lista.map(() => 'falso-id') };
  }),
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { cifrarLinha, indiceObjetoNoEspaco } from '../campos-cifrados.js';
import { criptoPadrao, esquecerConferencia } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { inventarioDeRegra } from '../test/inventario-regra.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import { backfillDependencias } from '../../scripts/cripto.mjs';
import localidades from '../../api/localidades.js';
import objetos from '../../api/objetos.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;
const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
};
const token = Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)]));

const CONFIG = fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', 'config-nat.txt'), 'utf8');
const CONFIG_CENTRAL = CONFIG.replace('    set gui-dns-database enable', '    set central-nat enable');
const CONFIG_OUTRA = CONFIG.replace('"POOL_OVERLOAD"', '"POOL_SO_OUTRA"').replace('"VIP_LTE"', '"VIP_SO_OUTRA"');

const importar = (localidade, conteudo) =>
  chamar(localidades, { body: { type: 'import', localidade, conteudo }, token: token.paiA });

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  const loc = (id, nome) => ({ id, nome, empresa: PAI_A, filha_uuid: FILHA_A });
  // NULA: importada com os comandos antigos (central_nat null).
  const nula = inventarioDeRegra(PAI_A, 'NULA');
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [loc(10, 'MATRIZ'), loc(12, 'OUTRA'), loc(13, 'CENTRAL'), { ...loc(14, 'NULA'), central_nat: null }],
    interfaces: nula.interfaces,
    objetos: nula.objetos,
    tasks: [],
  });
  esquecerConferencia();
  emails.length = 0;
  for (const [nome, conteudo] of [
    ['MATRIZ', CONFIG],
    ['OUTRA', CONFIG_OUTRA],
    ['CENTRAL', CONFIG_CENTRAL],
  ]) {
    expect((await importar(nome, conteudo)).status).toBe(200);
  }
});
afterEach(() => vi.restoreAllMocks());

const t = (body, tk = token.filhaA) => chamar(tasks, { body, token: tk });
const REGRA = {
  type: 'createRegra',
  nomeRegra: 'REGRA-NAT',
  interfaceOrigem: 'ZONA_LAN',
  interfaceDestino: 'wan1',
  objetoorigem: 'REDE_LAN',
  objetodestino: 'all',
  porta: 'HTTPS',
  action: 'accept',
  nat: 'enable',
  localidade: 'MATRIZ',
};
const REGRA_NULA = {
  localidade: 'NULA',
  interfaceOrigem: 'port1',
  interfaceDestino: 'port1',
  objetoorigem: 'all',
  objetodestino: 'all',
};
const VIP = { extip: '200.1.1.10', mappedip: '10.0.0.50', extintf: 'any' };
const PF = { ...VIP, portForward: true, protocolo: 'TCP', extport: '443', mappedport: '8443' };
const POOL = { tipo: 'overload', inicio: '200.1.1.20', fim: '200.1.1.30' };
const regra = (extra = {}) => t({ ...REGRA, ...extra });
const vip = (dados = VIP, extra = {}) =>
  t({ type: 'createObjeto', formType: 'vip', nomeObj: 'VIP_NOVO', localidade: 'MATRIZ', vip: dados, ...extra });
const pool = (dados = POOL, extra = {}) =>
  t({ type: 'createObjeto', formType: 'ippool', nomeObj: 'POOL_NOVO', localidade: 'MATRIZ', ippool: dados, ...extra });

const linhaDe = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const decifrada = (id) => claro('tasks', linhaDe(id));
const get = async (taskId, tk = token.paiA) => (await t({ type: 'get', taskId }, tk)).body.task;
const noInventario = (nome, localidade = 'MATRIZ') =>
  db()
    .linhas('objetos')
    .filter((o) => o.localidade === localidade && claro('objetos', o).nome === nome);

/** Passou: 200. Devolve o corpo. */
async function ok(promessa) {
  const r = await promessa;
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

/** Recusa: nada gravado, nenhum número gasto e nenhum e-mail. */
async function recusa(chamada, status, body) {
  const antes = [db().linhas('tasks').length, db().linhas('objetos').length, emails.length];
  const reservas = () => db().log.filter((l) => l.rpc === 'reservar_numero_chamado').length;
  const numeros = reservas();
  const r = await chamada();
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  expect(r.body).toMatchObject(body);
  expect([db().linhas('tasks').length, db().linhas('objetos').length, emails.length]).toEqual(antes);
  expect(reservas()).toBe(numeros);
  return r;
}

describe('importação', () => {
  it('responde centralNat e as contagens; grava central_nat, info cifrado e o nome_hash do espaço', async () => {
    const r = await importar('MATRIZ', CONFIG);
    expect(r.body).toMatchObject({ centralNat: false, contagem: { vips: 6, gruposVip: 2, ippools: 4 } });
    expect(JSON.stringify(r.body)).not.toMatch(/VIP_|POOL_|203\.0/);
    const central = (nome) =>
      db()
        .linhas('localidades')
        .find((l) => l.nome === nome).central_nat;
    expect([central('MATRIZ'), central('CENTRAL'), central('NULA')]).toEqual([false, true, null]);

    const [linhaVip] = noInventario('VIP_TCP');
    const [linhaPool] = noInventario('POOL_OVERLOAD');
    for (const l of [linhaVip, linhaPool]) expect(l).toMatchObject({ info: expect.stringMatching(/^enc:v/) });
    // VIP: o hash do espaço dos endereços (sem prefixo); pool: outro espaço, outro hash para o mesmo nome.
    const hash = (nome, categoria) => indiceObjetoNoEspaco(criptoPadrao, PAI_A, categoria, nome);
    expect(linhaVip.nome_hash).toBe(hash('VIP_TCP', 'endereco'));
    expect(linhaPool.nome_hash).toBe(hash('POOL_OVERLOAD', 'ippool'));
    expect(linhaPool.nome_hash).not.toBe(hash('POOL_OVERLOAD', 'endereco'));
    // A coluna antiga `tipo` continua só dos endereços.
    expect(linhaVip.tipo ?? null).toBeNull();
    expect(noInventario('REDE_LAN')[0].tipo).toBe('origem/destino');
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('inventarioStatus.centralNat; objetos.list com o texto e o campo nat, nunca o JSON', async () => {
    const status = async (localidade) =>
      (await chamar(localidades, { body: { type: 'inventarioStatus', localidade }, token: token.filhaA })).body
        .centralNat;
    expect([await status('MATRIZ'), await status('CENTRAL'), await status('NULA')]).toEqual([false, true, null]);

    const lista = await chamar(objetos, {
      body: { type: 'list', localidade: 'MATRIZ', categorias: ['vip', 'grupo_vip', 'ippool'] },
      token: token.filhaA,
    });
    const item = (nome) => lista.body.find((o) => o.nome === nome);
    expect(lista.body).toHaveLength(12);
    expect(item('VIP_TCP')).toEqual({
      nome: 'VIP_TCP',
      info: '203.0.113.11 → 10.0.0.6 · TCP 443 → 8443',
      categoria: 'vip',
      nat: { tipo: 'static-nat', extintf: 'wan1' },
    });
    expect(item('GRP_VIP_WAN1')).toMatchObject({
      info: 'set member VIP_TCP, VIP_BALANCEADO',
      nat: { extintf: 'wan1', membros: ['VIP_TCP', 'VIP_BALANCEADO'] },
    });
    expect(item('POOL_OVERLOAD')).toMatchObject({
      info: '203.0.113.20 - 203.0.113.30 · overload',
      nat: { tipo: 'overload' },
    });
    expect(lista.body.some((o) => String(o.info).startsWith('{'))).toBe(false);
  });
});

describe('createRegra: NAT', () => {
  it('sem NAT e IP da interface: como antes, nat_info null', async () => {
    for (const [nat, valor, texto] of [
      ['disable', 0, 'Desativado'],
      ['enable', 1, 'IP da interface de saída'],
    ]) {
      const { taskId } = await ok(regra({ nomeRegra: `R-${nat}`, nat }));
      expect(linhaDe(taskId)).toMatchObject({ nat: valor, nat_info: null });
      expect(decifrada(taskId).script).toContain(`    set nat "${nat}"\n    set logtraffic`);
      expect(emails.at(-1).html).toContain(texto);
    }
  });

  it('IP pool: script, nat_info cifrado, get com natInfo (nunca nat_info) e e-mail', async () => {
    const { taskId } = await ok(regra({ natPool: 'POOL_OVERLOAD' }));
    expect(linhaDe(taskId).nat_info).toMatch(/^enc:v/);
    expect(linhaDe(taskId).nat).toBe(1);
    expect(decifrada(taskId).script).toContain(
      '    set nat "enable"\n    set ippool enable\n    set poolname "POOL_OVERLOAD"\n    set logtraffic'
    );
    for (const tk of [token.paiA, token.filhaA]) {
      const task = await get(taskId, tk);
      expect(task.natInfo).toEqual({ pool: 'POOL_OVERLOAD' });
      expect(task).not.toHaveProperty('nat_info');
    }
    expect(emails.at(-1).html).toContain('IP pool POOL_OVERLOAD');
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('os pools de tipos só importados também valem; nome com vírgula é um nome só', async () => {
    await ok(regra({ nomeRegra: 'R1', natPool: 'POOL_PBA' }));
    await importar('OUTRA', CONFIG.replace('"POOL_OVERLOAD"', '"POOL A, B"'));
    const { taskId } = await ok(regra({ nomeRegra: 'R2', localidade: 'OUTRA', natPool: 'POOL A, B' }));
    expect(decifrada(taskId).script).toContain('set poolname "POOL A, B"');
  });

  it('400: pool sem NAT, com deny, com quebra de linha', async () => {
    for (const extra of [{ nat: 'disable' }, { action: 'deny' }, { natPool: 'POOL\nset x' }]) {
      await recusa(() => regra({ natPool: 'POOL_OVERLOAD', ...extra }), 400, { code: 'validacao' });
    }
  });

  it('400 objeto_inexistente: pool de outra localidade, de outra categoria ou lista de pools', async () => {
    for (const natPool of ['POOL_SO_OUTRA', 'REDE_LAN', 'VIP_TCP', 'pool_overload', 'POOL_OVERLOAD,POOL_1_1']) {
      await recusa(() => regra({ natPool }), 400, {
        code: 'objeto_inexistente',
        campos: [{ campo: 'natPool', nomes: [natPool] }],
      });
    }
  });
});

describe('createRegra: VIP no destino', () => {
  const WAN = { interfaceOrigem: 'wan1', interfaceDestino: 'ZONA_LAN', objetoorigem: 'all', nat: 'disable' };

  it.each([
    ['extintf any', 'port5', 'VIP_SIMPLES'],
    ['a própria origem', 'wan1', 'VIP_TCP'],
    ['a origem com alias', 'wan1 (alias: INTERNET_A)', 'VIP_TCP'],
    ['origem any', 'any', 'VIP_TCP'],
    ['membro da zona', 'ZONA_WAN', 'VIP_UDP_FAIXA'],
    ['membro do SD-WAN', 'virtual-wan-link', 'VIP_LTE'],
    ['grupo de VIP na interface', 'wan1', 'GRP_VIP_WAN1'],
    ['grupo de VIP any', 'port5', 'GRP_VIP_QUALQUER'],
    ['VIP e endereço comum juntos', 'wan1', 'VIP_TCP,REDE_LAN'],
  ])('aceita: %s', async (_caso, interfaceOrigem, objetodestino) => {
    const { taskId } = await ok(regra({ ...WAN, interfaceOrigem, objetodestino }));
    expect(decifrada(taskId).script).toContain(`set dstaddr "${objetodestino.split(',')[0]}"`);
  });

  it('deny com VIP é aceita', async () => {
    await ok(regra({ ...WAN, action: 'deny', objetodestino: 'VIP_TCP' }));
  });

  it.each([
    ['outra interface', 'port5', 'VIP_TCP', 'wan1'],
    ['zona sem a interface', 'ZONA_LAN', 'VIP_UDP_FAIXA', 'wan2'],
    ['grupo de VIP de outra interface', 'ZONA_WAN', 'GRP_VIP_WAN1', 'wan1'],
  ])('400 vip_interface: %s', async (_caso, interfaceOrigem, objetodestino, extintf) => {
    await recusa(() => regra({ ...WAN, interfaceOrigem, objetodestino: `all, ${objetodestino}` }), 400, {
      code: 'vip_interface',
      message: `Este VIP está associado à interface ${extintf} e não vai funcionar com a origem escolhida.`,
      campos: [{ campo: 'objetodestino', nomes: [objetodestino] }],
    });
  });

  it('400 objeto_inexistente: access-proxy, VIP de outra localidade, VIP na origem e em grupo de endereços', async () => {
    for (const objetodestino of ['VIP_ZTNA', 'VIP_SO_OUTRA', 'POOL_OVERLOAD']) {
      await recusa(() => regra({ ...WAN, objetodestino }), 400, {
        code: 'objeto_inexistente',
        campos: [{ campo: 'objetodestino', nomes: [objetodestino] }],
      });
    }
    await recusa(() => regra({ ...WAN, objetoorigem: 'VIP_SIMPLES' }), 400, {
      code: 'objeto_inexistente',
      campos: [{ campo: 'objetoorigem', nomes: ['VIP_SIMPLES'] }],
    });
    const grupo = { type: 'createObjeto', formType: 'addressGroup', nomeObj: 'G', localidade: 'MATRIZ' };
    await recusa(() => t({ ...grupo, membros: 'REDE_LAN, VIP_SIMPLES' }), 400, {
      code: 'objeto_inexistente',
      campos: [{ campo: 'membros', nomes: ['VIP_SIMPLES'] }],
    });
  });
});

describe('Central NAT e localidade não reimportada', () => {
  it('ligado: nat null, nenhuma linha de NAT e o e-mail diz que não foi gerado', async () => {
    const { taskId } = await ok(regra({ localidade: 'CENTRAL', nat: 'disable' }));
    expect(linhaDe(taskId)).toMatchObject({ nat: null, nat_info: null });
    expect(decifrada(taskId).script).not.toMatch(/set (nat|ippool|poolname)/);
    expect(emails.at(-1).html).toContain('Não gerado (Central NAT)');
    expect(await get(taskId)).toMatchObject({ nat: null, natInfo: null, acao: 1 });
  });

  it('ligado: recusa nat enable, IP pool, VIP e grupo de VIP', async () => {
    const wan = { localidade: 'CENTRAL', nat: 'disable', interfaceOrigem: 'wan1' };
    for (const extra of [
      { nat: 'enable' },
      { nat: 'enable', natPool: 'POOL_OVERLOAD' },
      { objetodestino: 'VIP_TCP' },
      { objetodestino: 'GRP_VIP_WAN1' },
    ]) {
      await recusa(() => regra({ ...wan, ...extra }), 400, { code: 'nat_indisponivel', motivo: 'central_nat' });
    }
  });

  it('null: regra comum e NAT da interface passam; IP pool, reimportar', async () => {
    await ok(regra({ ...REGRA_NULA, nomeRegra: 'N1', nat: 'disable' }));
    await ok(regra({ ...REGRA_NULA, nomeRegra: 'N2' }));
    await recusa(() => regra({ ...REGRA_NULA, nomeRegra: 'N3', natPool: 'X' }), 400, {
      code: 'nat_indisponivel',
      motivo: 'reimportar',
    });
  });

  it('VIP e IP pool só com o Central NAT desligado', async () => {
    for (const pedir of [vip, pool]) {
      for (const [localidade, motivo] of [
        ['CENTRAL', 'central_nat'],
        ['NULA', 'reimportar'],
      ]) {
        await recusa(() => pedir(undefined, { localidade }), 400, { code: 'nat_indisponivel', motivo });
      }
    }
  });
});

describe('createObjeto: VIP', () => {
  it('port forward: script, nat_info, inventário e e-mail', async () => {
    const { taskId, numero } = await ok(vip({ ...PF, extintf: 'wan1 (alias: INTERNET_A)' }, { desc: 'Portal' }));
    const linha = decifrada(taskId);
    expect(linha.type).toBe('vip');
    expect(linha.script).toBe(
      [
        'config firewall vip',
        '    edit "VIP_NOVO"',
        '    set extip 200.1.1.10',
        '    set mappedip "10.0.0.50"',
        '    set extintf "wan1"',
        '    set portforward enable',
        '    set protocol tcp',
        '    set extport 443',
        '    set mappedport 8443',
        `    set comment "Portal | ISendIt#${numero}"`,
        'next',
        'end',
      ].join('\n')
    );
    expect((await get(taskId)).natInfo).toEqual({
      extip: '200.1.1.10',
      mappedip: '10.0.0.50',
      extintf: 'wan1',
      portforward: true,
      protocolo: 'TCP',
      extport: '443',
      mappedport: '8443',
    });
    const [obj] = noInventario('VIP_NOVO');
    expect(obj).toMatchObject({ categoria: 'vip', origem: 'tarefa', info: expect.stringMatching(/^enc:v/) });
    expect(linhaDe(taskId).nat_info).toMatch(/^enc:v/);
    const lista = await chamar(objetos, {
      body: { type: 'list', localidade: 'MATRIZ', categorias: ['vip'] },
      token: token.filhaA,
    });
    expect(lista.body.find((o) => o.nome === 'VIP_NOVO')).toMatchObject({
      info: '200.1.1.10 → 10.0.0.50 · TCP 443 → 8443',
      nat: { extintf: 'wan1' },
      pendente: { tarefaId: taskId, numero, status: 'aberto' },
    });
    for (const texto of ['VIP', '200.1.1.10', '10.0.0.50', '8443']) expect(emails.at(-1).html).toContain(texto);
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('sem port forward: protocolo e portas descartados; extintf ausente = any; membro de zona vale', async () => {
    const { taskId } = await ok(vip({ ...PF, portForward: false, extport: 'lixo', extintf: undefined }));
    expect((await get(taskId)).natInfo).toMatchObject({ extintf: 'any', portforward: false, extport: null });
    expect(decifrada(taskId).script).not.toMatch(/portforward|protocol|extport|mappedport/);
    await ok(vip({ ...VIP, extintf: 'port7' }, { nomeObj: 'VIP_ZONA' }));
    await ok(vip({ ...VIP, extintf: 'lte1' }, { nomeObj: 'VIP_SDWAN' }));
  });

  it('400 validacao: IPs, protocolo e portas', async () => {
    for (const dados of [
      undefined,
      null,
      { ...VIP, extip: '0.0.0.0' },
      { ...VIP, extip: '200.1.1.256' },
      { ...VIP, mappedip: '' },
      { ...VIP, mappedip: '10.0.0.1-10.0.0.9' },
      { ...VIP, extip: '1.1.1.1\nset x' },
      { ...VIP, extintf: 'wan1"\nset x' },
      { ...PF, protocolo: 'SCTP' },
      { ...PF, protocolo: undefined },
      { ...PF, extport: '0' },
      { ...PF, extport: '65536' },
      { ...PF, extport: '' },
      { ...PF, mappedport: '' },
      { ...PF, extport: '20-10' },
      { ...PF, extport: '1000-1010', mappedport: '2000-2009' },
      { ...PF, extport: '443\n444' },
    ]) {
      const body = { type: 'createObjeto', formType: 'vip', nomeObj: 'V', localidade: 'MATRIZ', vip: dados };
      await recusa(() => t(body), 400, { code: 'validacao' });
    }
    await ok(vip({ ...PF, extport: '1000-1010', mappedport: '2000-2010' }));
  });

  it('400 objeto_inexistente: interface fora do inventário ou uma zona', async () => {
    for (const extintf of ['wan9', 'ZONA_WAN', 'virtual-wan-link']) {
      await recusa(() => vip({ ...VIP, extintf }), 400, {
        code: 'objeto_inexistente',
        campos: [{ campo: 'vip.extintf', nomes: [extintf] }],
      });
    }
  });

  it('409: nome no espaço dos endereços (endereço, grupo, VIP e grupo de VIP), em outra caixa', async () => {
    for (const nomeObj of ['rede_lan', 'grp_lan', 'vip_tcp', 'grp_vip_wan1']) {
      await recusa(() => vip(VIP, { nomeObj }), 409, { code: 'nome_duplicado', motivo: 'firewall' });
    }
    await ok(vip());
    // O contrário também: um endereço com o nome do VIP pedido.
    const ip = { type: 'createObjeto', formType: 'ip', nomeObj: 'vip_novo', ip: '10.0.0.1', masc: '/32' };
    await recusa(() => t({ ...ip, localidade: 'MATRIZ' }), 409, { code: 'nome_duplicado', motivo: 'chamado' });
    await ok(vip(VIP, { nomeObj: 'POOL_OVERLOAD' }));
  });
});

describe('createObjeto: IP pool', () => {
  it('script com comments, nat_info, inventário e e-mail', async () => {
    const { taskId, numero } = await ok(pool({ ...POOL, tipo: 'one-to-one' }));
    expect(decifrada(taskId).script).toBe(
      [
        'config firewall ippool',
        '    edit "POOL_NOVO"',
        '    set type one-to-one',
        '    set startip 200.1.1.20',
        '    set endip 200.1.1.30',
        `    set comments "ISendIt#${numero}"`,
        'next',
        'end',
      ].join('\n')
    );
    expect((await get(taskId)).natInfo).toEqual({ ...POOL, tipo: 'one-to-one' });
    expect(noInventario('POOL_NOVO')[0]).toMatchObject({ categoria: 'ippool', origem: 'tarefa' });
    expect(emails.at(-1).html).toContain('one-to-one');
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('a faixa é comparada como número; tipo padrão overload', async () => {
    const { taskId } = await ok(pool({ inicio: '9.0.0.0', fim: '10.0.0.0' }));
    expect((await get(taskId)).natInfo.tipo).toBe('overload');
    await ok(pool({ inicio: '200.0.0.1', fim: '200.0.0.1' }, { nomeObj: 'UM_IP' }));
  });

  it('400 validacao', async () => {
    for (const dados of [
      { ...POOL, fim: '200.1.1.19' },
      { ...POOL, inicio: '0.0.0.0' },
      { ...POOL, fim: 'x' },
      { ...POOL, tipo: 'fixed-port-range' },
      { ...POOL, inicio: '200.1.1.20\nset x' },
      null,
    ]) {
      await recusa(() => pool(dados), 400, { code: 'validacao' });
    }
  });

  it('nome: único entre os pools, livre em relação aos endereços; verificarNome', async () => {
    await recusa(() => pool(POOL, { nomeObj: 'pool_overload' }), 409, { code: 'nome_duplicado' });
    await ok(pool(POOL, { nomeObj: 'REDE_LAN' }));
    const livre = async (espaco, nome) =>
      (await t({ type: 'verificarNome', localidade: 'MATRIZ', espaco, nome })).body.livre;
    expect(await livre('ippool', 'pool_1_1')).toBe(false);
    expect(await livre('ippool', 'VIP_TCP')).toBe(true);
    expect(await livre('endereco', 'vip_tcp')).toBe(false);
    expect(await livre('endereco', 'POOL_1_1')).toBe(true);
  });
});

describe('dependências', () => {
  const concluir = async (taskId, status = 'concluido') => {
    linhaDe(taskId).responsavel_usuario = PAI_A;
    return t({ type: 'updateStatus', taskId, status }, token.paiA);
  };
  const cenario = async () => {
    const v = await ok(vip(VIP));
    const p = await ok(pool());
    emails.length = 0;
    const r = await ok(regra({ objetodestino: 'VIP_NOVO', natPool: 'POOL_NOVO' }));
    return { v, p, r };
  };

  it('VIP e pool pendentes bloqueiam a regra: script em lugar nenhum; concluir os dois desbloqueia', async () => {
    const { v, p, r } = await cenario();
    expect(r.bloqueado).toBe(true);
    expect(r.dependencias.map((d) => d.id).sort()).toEqual([v.taskId, p.taskId].sort());
    for (const tk of [token.paiA, token.filhaA]) {
      const task = await get(r.taskId, tk);
      expect(task.bloqueado).toBe(true);
      expect(task).not.toHaveProperty('script');
    }
    expect(emails.map((e) => e.html).join()).not.toContain('config firewall policy');
    expect((await concluir(r.taskId)).body.code).toBe('dependencia_pendente');

    expect((await concluir(v.taskId)).status).toBe(200);
    expect((await get(r.taskId)).bloqueado).toBe(true);
    expect((await concluir(p.taskId)).status).toBe(200);
    const task = await get(r.taskId);
    expect(task.bloqueado).toBe(false);
    expect(task.script).toContain('set poolname "POOL_NOVO"');
  });

  it.each(['v', 'p'])('cancelar um (%s) cancela a regra e tira o objeto do inventário', async (qual) => {
    const c = await cenario();
    expect((await concluir(c[qual].taskId, 'cancelado')).status).toBe(200);
    expect(linhaDe(c.r.taskId).status).toBe('cancelado');
    expect(noInventario(qual === 'v' ? 'VIP_NOVO' : 'POOL_NOVO')).toHaveLength(0);
    expect(noInventario(qual === 'v' ? 'POOL_NOVO' : 'VIP_NOVO')).toHaveLength(1);
  });

  it('backfillDependencias acha o VIP do destino e o pool do nat_info', async () => {
    const { v, p, r } = await cenario();
    db().tabelas.tarefa_dependencias = [];
    const saida = await backfillDependencias({ supabase: db(), cripto: criptoPadrao, aplicar: true });
    expect(saida.gravadas).toBe(2);
    expect(
      db()
        .linhas('tarefa_dependencias')
        .map((d) => [d.tarefa_id, d.depende_de])
        .sort()
    ).toEqual(
      [
        [r.taskId, v.taskId],
        [r.taskId, p.taskId],
      ].sort()
    );
    expect(JSON.stringify(saida)).not.toMatch(/NOVO/);
  });
});

describe('mensagens em inglês', () => {
  it('nat_indisponivel, vip_interface e validação', async () => {
    const en = (body) => chamar(tasks, { body, token: token.filhaA, headers: { 'x-idioma': 'en' } });
    expect((await en({ ...REGRA, localidade: 'CENTRAL' })).body.message).toMatch(/uses Central NAT/);
    expect((await en({ ...REGRA, objetodestino: 'VIP_TCP' })).body.message).toBe(
      'This VIP is bound to interface wan1 and will not work with the selected source.'
    );
    expect((await en({ ...REGRA, nat: 'disable', natPool: 'X' })).body.message).toMatch(/requires NAT enabled/);
  });
});
