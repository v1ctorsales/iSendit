/*
 * T2, fase 2 (024): pedido de VPN IPsec (tasks.createVpn). Conferências, nomes, script, vpn_info, dependências nos dois
 * sentidos, e-mails e a garantia de que uma chave (PSK) mandada à mão não chega a lugar nenhum. Supabase falso em memória.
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

import { CAMPOS, cifrarLinha } from '../campos-cifrados.js';
import { ehCifrado, esquecerConferencia } from '../cripto.js';
import { LINHA_PSK_PENDENTE } from '../fortios/vpn.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import localidades from '../../api/localidades.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;
const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_C = 'cccccccc-1111-4000-8000-0000000000c1';
const CAIO = 'aaaaaaaa-3333-4000-8000-0000000000a3'; // Analista do cliente A
const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
  filhaC: { id: 4, uuid: FILHA_C, nome: 'Cliente C', email: 'c@filha', destinataria: false, empresaPai_uuid: PAI_A },
};
const token = {
  ...Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)])),
  caio: tokenDe(EMPRESAS.filhaA, { id: CAIO, perfil: 'analista' }),
};

const endereco = (nome, ...sets) => [`    edit "${nome}"`, ...sets.map((s) => `        ${s}`), '    next'].join('\n');
const sub = (nome, ip, mascara = '255.255.255.0') => endereco(nome, `set subnet ${ip} ${mascara}`);
const grupo = (nome, ...m) => endereco(nome, `set member ${m.map((x) => `"${x}"`).join(' ')}`);
const varias = Array.from({ length: 101 }, (_, i) => `N${i}`);

/** config-t2.txt com mais endereços, grupos, um VIP e o serviço ALL. */
const CONFIG = fs
  .readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', 'config-t2.txt'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(
    'config firewall address\n',
    [
      'config firewall address',
      sub('FILIAL', '10.20.0.0'),
      sub('FILIAL2', '10.20.1.9'),
      sub('LAN_PARTE', '10.10.0.128', '255.255.255.128'),
      sub('PUBLICA', '200.0.0.0', '255.0.0.0'),
      sub('PRIVADA', '10.0.0.0', '255.0.0.0'),
      endereco('SITE', 'set type fqdn', 'set fqdn "a.com"'),
      endereco('MAC1', 'set type mac', 'set macaddr "aa:bb:cc:dd:ee:ff"'),
      endereco('FAIXA', 'set type iprange', 'set start-ip 10.30.0.1', 'set end-ip 10.30.0.9'),
      ...varias.map((n, i) => sub(n, `172.16.${i}.0`)),
      '',
    ].join('\n')
  )
  .replace(
    'config firewall addrgrp\n',
    [
      'config firewall addrgrp',
      grupo('GRP_FILIAIS', 'FILIAL', 'FILIAL2'),
      grupo('GRP_DE_GRP', 'GRP_FILIAIS'),
      grupo('GRP_RUIM', 'FILIAL', 'SITE'),
      grupo('GRP_100', ...varias.slice(1)),
      grupo('GRP_101', ...varias),
      '',
    ].join('\n')
  )
  .replace(
    'config firewall vip\n',
    `config firewall vip\n${endereco('VIP1', 'set extip 203.0.113.3', 'set mappedip "10.10.0.5"', 'set extintf "any"')}\n`
  )
  .replace(
    'config firewall service custom\n',
    `config firewall service custom\n${endereco('ALL', 'set protocol IP')}\n`
  );

const t = (body, tk = token.filhaA) => chamar(tasks, { body, token: tk });
const importar = async (conteudo = CONFIG) => {
  const r = await chamar(localidades, { body: { type: 'import', localidade: 'MATRIZ', conteudo }, token: token.paiA });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
};

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas),
      usuario({ id: CAIO, empresa: FILHA_A, email: 'caio@filha', senha: 'x', nome: 'Caio' }),
    ],
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'DE_OUTRO', empresa: PAI_A, filha_uuid: FILHA_C },
    ],
    interfaces: [],
    objetos: [],
    tasks: [],
  });
  esquecerConferencia();
  await importar();
  emails.length = 0;
});
afterEach(() => vi.restoreAllMocks());

const PEDIDO = {
  type: 'createVpn',
  localidade: 'MATRIZ',
  nome: 'VPN-SP',
  wan: 'wan1',
  redesLocais: 'REDE_LAN',
  redesRemotas: 'FILIAL',
  peer: '198.51.100.20',
  interfaceLocal: 'ZONA_LAN',
};
const pedir = (extra = {}, tk) => t({ ...PEDIDO, ...extra }, tk);
const ok = async (promessa) => {
  const r = await promessa;
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const linhas = (tabela) => db().linhas(tabela);
const tarefa = (id) => linhas('tasks').find((x) => x.id === id);
const infoDe = (id) => JSON.parse(claro('tasks', tarefa(id)).vpn_info);
const get = async (taskId, tk = token.paiA) => (await ok(t({ type: 'get', taskId }, tk))).task;
const temTunel = (nome) => linhas('interfaces').some((i) => i.nome === nome);
const mudar = async (taskId, status) => {
  tarefa(taskId).responsavel_usuario ??= PAI_A;
  return t({ type: 'updateStatus', taskId, status }, token.paiA);
};
const regra = (extra = {}) =>
  t({
    type: 'createRegra',
    localidade: 'MATRIZ',
    nomeRegra: 'R1',
    interfaceOrigem: 'ZONA_LAN',
    interfaceDestino: 'any',
    objetoorigem: 'REDE_LAN',
    objetodestino: 'FILIAL',
    porta: 'HTTPS',
    action: 'accept',
    ...extra,
  });
const objeto = (nomeObj, ip = '10.50.0.0') =>
  t({ type: 'createObjeto', formType: 'ip', localidade: 'MATRIZ', nomeObj, ip, masc: '/24' });

/** Recusa: nada gravado, nenhum número gasto, nenhum e-mail. */
async function recusado(promessa, status, code, campo) {
  const antes = [linhas('tasks').length, linhas('interfaces').length, emails.length];
  db().log.length = 0;
  const r = await promessa;
  expect([r.status, r.body.code], JSON.stringify(r.body)).toEqual([status, code]);
  if (campo) expect(r.body.campos.map((c) => c.campo)).toContain(campo);
  expect([linhas('tasks').length, linhas('interfaces').length, emails.length]).toEqual(antes);
  expect(JSON.stringify(db().log)).not.toContain('reservar_numero_chamado');
  return r.body;
}

describe('createVpn', () => {
  it('padrão: grava cifrado, túnel no inventário, script com a PSK pendente, e-mail', async () => {
    const body = await ok(pedir({ desc: 'Filial SP', obs: 'urgente' }));
    expect(body).toMatchObject({ message: 'VPN enviada.', bloqueado: false, dependencias: [] });
    const linha = tarefa(body.taskId);
    expect(ehCifrado(linha.vpn_info)).toBe(true);
    expect(textoPuroNoBanco(db())).toEqual([]);
    expect(linha).toMatchObject({ type: 'vpn', nome: 'VPN-SP', status: 'aberto', numero: body.numero });
    expect(infoDe(body.taskId)).toEqual({
      v: 1,
      wan: { interface: 'wan1', zona: 'virtual-wan-link', ip: '203.0.113.2' },
      peer: '198.51.100.20',
      interfaceLocal: 'ZONA_LAN',
      servicos: ['ALL'],
      gerarRegras: true,
      redesLocais: ['REDE_LAN'],
      redesRemotas: ['FILIAL'],
      cidrLocais: ['10.10.0.0/24'],
      cidrRemotas: ['10.20.0.0/24'],
      ike: 2,
      dpd: 'on-idle',
      seletores: 'todos',
      fase1: { proposta: 'aes256-sha256', dh: 14, keylife: 86400 },
      fase2: { proposta: 'aes256-sha256', pfs: true, dh: 14, keylife: 43200 },
    });
    expect(linhas('interfaces').find((i) => i.nome === 'VPN-SP')).toMatchObject({
      tipo: 'vpn',
      origem: 'tarefa',
      tarefa_id: body.taskId,
    });

    const script = (await get(body.taskId)).script;
    expect(script).toContain(LINHA_PSK_PENDENTE);
    expect(script).toContain(`set comments "Filial SP | ISendIt#${body.numero}"`);
    expect(emails).toHaveLength(1);
    expect(emails[0].subject).toContain(`#${body.numero}`);
    expect(emails[0].subject).toContain('VPN IPsec');
    expect(emails[0].html).toContain('A chave não está neste e-mail. Copie o script pelo iSendIt para incluí-la.');
    expect(emails[0].html).toContain('&lt;PSK PENDENTE');
    for (const x of ['198.51.100.20', 'REDE_LAN', 'FILIAL', 'VPN-SP_OUT', 'urgente']) {
      expect(emails[0].html).toContain(x);
    }
  });

  it('opções: IKEv1 específico, GCM, PFS desligado, sem regras; números como texto; WAN com IP dinâmico', async () => {
    const v1 = await ok(pedir({ ike: '1', seletores: 'especificos', wan: 'wan2', fase1Keylife: '120' }));
    expect(infoDe(v1.taskId)).toMatchObject({ ike: 1, wan: { ip: null }, fase1: { keylife: 120 } });
    expect((await get(v1.taskId)).script).toContain('set src-subnet 10.10.0.0 255.255.255.0');

    const gcm = await ok(
      pedir({ nome: 'V2', fase1Proposta: 'aes256gcm', fase2Proposta: 'aes256gcm', pfs: false, fase2Dh: 21 })
    );
    expect(infoDe(gcm.taskId)).toMatchObject({
      fase1: { proposta: 'aes256gcm-prfsha384' },
      fase2: { proposta: 'aes256gcm', pfs: false, dh: null },
    });

    const sem = await ok(pedir({ nome: 'V3', gerarRegras: false, servicos: 'NAO_EXISTE', interfaceLocal: 'any' }));
    expect(infoDe(sem.taskId)).toMatchObject({ gerarRegras: false, interfaceLocal: null, servicos: [] });
    expect((await get(sem.taskId)).script).not.toContain('config firewall policy');
  });

  it('grupo expandido vira rotas; interface local sem o alias', async () => {
    const { taskId } = await ok(pedir({ redesRemotas: 'GRP_DE_GRP', interfaceLocal: 'port5 (alias: DMZ)' }));
    expect(infoDe(taskId)).toMatchObject({ interfaceLocal: 'port5', cidrRemotas: ['10.20.0.0/24', '10.20.1.0/24'] });
    const { script } = await get(taskId);
    expect(script.match(/set blackhole enable/g)).toHaveLength(2);
    expect(script).toContain('set dstaddr "GRP_DE_GRP"');
  });

  it('leitura: vpnInfo para todos que veem; script só para a Administradora e o Admin do cliente', async () => {
    const { taskId } = await ok(pedir({}, token.caio)); // o Analista do cliente pode pedir
    for (const [tk, ve] of [
      [token.paiA, true],
      [token.filhaA, true],
      [token.caio, false],
    ]) {
      const task = await get(taskId, tk);
      expect(task.vpnInfo.peer).toBe('198.51.100.20');
      expect(task).not.toHaveProperty('vpn_info');
      expect('script' in task).toBe(ve);
    }
    expect((await t({ type: 'get', taskId }, token.filhaC)).status).toBe(404);
  });

  it('Administradora = 403; localidade de outro cliente = 404; sem serviços importados = 409', async () => {
    expect((await pedir({}, token.paiA)).status).toBe(403);
    await recusado(pedir({ localidade: 'DE_OUTRO' }), 404, 'nao_encontrada');
    db().tabelas.objetos = linhas('objetos').filter((o) => o.categoria !== 'servico');
    await recusado(pedir(), 409, 'inventario_desatualizado');
  });

  it('localidade importada antes da T2 (vpn_nomes null) não bloqueia', async () => {
    linhas('localidades')[0].vpn_nomes = null;
    await ok(pedir());
  });
});

describe('validação (400, nada gravado)', () => {
  it.each([
    ['nome com 16 caracteres', { nome: 'A'.repeat(16) }],
    ['nome com espaço', { nome: 'VPN SP' }],
    ['nome com ponto', { nome: 'VPN.SP' }],
    ['nome com acento', { nome: 'VPN-SÃO' }],
    ['sem nome', { nome: '' }],
    ['comentário com o marcador', { desc: 'x isendit#1' }],
    ['comentário longo', { desc: 'x'.repeat(236) }],
    ['sem WAN', { wan: '' }],
    ['sem rede local', { redesLocais: ' , ' }],
    ['sem rede remota', { redesRemotas: undefined }],
    ...['0.1.2.3', '127.0.0.1', '224.0.0.1', '255.255.255.255', '1.2.3', 'a.com', '1.2.3.4/32'].map((peer) => [
      `peer ${peer}`,
      { peer },
    ]),
    ['ike', { ike: 3 }],
    ['proposta', { fase1Proposta: 'des-md5' }],
    ['GCM no IKEv1, phase1', { ike: 1, fase1Proposta: 'aes256gcm' }],
    ['GCM no IKEv1, phase2', { ike: 1, fase2Proposta: 'aes256gcm' }],
    ['DH', { fase1Dh: 2 }],
    ['DH da phase2', { fase2Dh: 5 }],
    ['keylife baixo', { fase1Keylife: 119 }],
    ['keylife alto', { fase2Keylife: 172801 }],
    ['keylife quebrado', { fase2Keylife: 300.5 }],
    ['pfs', { pfs: 'sim' }],
    ['seletores', { seletores: 'x' }],
    ['dpd', { dpd: 'disable' }],
    ['gerarRegras', { gerarRegras: 'sim' }],
    ['regras sem interface local', { interfaceLocal: '' }],
    ['interface local any', { interfaceLocal: 'any' }],
    ['quebra de linha', { redesLocais: 'REDE_LAN\nset x' }],
  ])('%s', (_, extra) => recusado(pedir(extra), 400, 'validacao'));

  it.each([
    ['WAN fora de zona SD-WAN', { wan: 'port5' }, 'wan_invalida', 'wan'],
    ['WAN que é túnel', { wan: 'VPN-SDWAN' }, 'wan_invalida', 'wan'],
    ['WAN = a própria zona', { wan: 'virtual-wan-link' }, 'wan_invalida', 'wan'],
    ['FQDN', { redesRemotas: 'SITE' }, 'rede_invalida', 'redesRemotas'],
    ['MAC', { redesLocais: 'MAC1' }, 'rede_invalida', 'redesLocais'],
    ['faixa', { redesRemotas: 'FAIXA' }, 'rede_invalida', 'redesRemotas'],
    ['VIP', { redesLocais: 'VIP1' }, 'rede_invalida', 'redesLocais'],
    ['all', { redesRemotas: 'all' }, 'rede_invalida', 'redesRemotas'],
    ['grupo com FQDN', { redesRemotas: 'GRP_RUIM' }, 'rede_invalida', 'redesRemotas'],
    ['101 redes', { redesRemotas: 'GRP_101' }, 'redes_demais', 'redesRemotas'],
    ['rede inexistente', { redesRemotas: 'NADA' }, 'objeto_inexistente', 'redesRemotas'],
    ['serviço inexistente', { servicos: 'HTTPS, NADA' }, 'objeto_inexistente', 'servicos'],
    ['interface local inexistente', { interfaceLocal: 'port9' }, 'objeto_inexistente', 'interfaceLocal'],
    ['mesma rede', { redesRemotas: 'REDE_LAN' }, 'redes_sobrepostas', 'redesRemotas'],
    ['rede contida', { redesRemotas: 'LAN_PARTE' }, 'redes_sobrepostas', 'redesLocais'],
    ['peer = IP da WAN', { peer: '203.0.113.2' }, 'peer_igual_wan', 'peer'],
    ['peer na rede remota', { redesRemotas: 'PUBLICA', peer: '200.1.1.1' }, 'peer_na_rede_remota', 'peer'],
    [
      'dois objetos com seletores específicos',
      { seletores: 'especificos', redesRemotas: 'FILIAL, FILIAL2' },
      'seletor_unico',
      'redesRemotas',
    ],
    [
      'grupo de várias redes no IKEv1 específico',
      { seletores: 'especificos', ike: 1, redesRemotas: 'GRP_FILIAIS' },
      'seletor_ikev1',
      'redesRemotas',
    ],
  ])('%s', (_, extra, code, campo) => recusado(pedir(extra), 400, code, campo));

  it('sobreposição cita os dois objetos; nos dois idiomas', async () => {
    const pt = await recusado(pedir({ redesRemotas: 'LAN_PARTE' }), 400, 'redes_sobrepostas');
    expect(pt.message).toBe('A rede local REDE_LAN e a rede remota LAN_PARTE se sobrepõem.');
    const en = await chamar(tasks, {
      body: { ...PEDIDO, redesRemotas: 'LAN_PARTE' },
      token: token.filhaA,
      headers: { 'x-idioma': 'en' },
    });
    expect(en.body.message).toBe('Local network REDE_LAN and remote network LAN_PARTE overlap.');
  });

  it('passam: rede vizinha, 200/8 × 10/8, 100 redes, grupo com IKEv2 específico', async () => {
    await ok(pedir({ nome: 'A1', redesLocais: 'FILIAL', redesRemotas: 'FILIAL2' }));
    await ok(pedir({ nome: 'A2', redesLocais: 'PUBLICA', redesRemotas: 'PRIVADA' }));
    await ok(pedir({ nome: 'A3', redesRemotas: 'GRP_100' }));
    await ok(pedir({ nome: 'A4', seletores: 'especificos', redesRemotas: 'GRP_FILIAIS' }));
  });
});

describe('nome da VPN', () => {
  const verificar = async (nome, extra = {}) =>
    await ok(t({ type: 'verificarNome', localidade: 'MATRIZ', espaco: 'vpn', nome, ...extra }));

  it.each([
    ['any', 'any'],
    ['interface', 'port5'],
    ['interface em outra caixa', 'PORT5'],
    ['zona', 'ZONA_LAN'],
    ['membro de zona', 'port3'],
    ['membro de SD-WAN', 'wan1'],
    ['túnel com alias', 'vpn-filial'],
    ['nome só da lista de VPNs', 'VPN-SO-LISTA'],
    ['nome cuja phase2 existe', 'OUTRA'],
  ])('%s = firewall', async (_, nome) => {
    const loc = linhas('localidades')[0];
    const nomes = JSON.stringify([...JSON.parse(claro('localidades', loc).vpn_nomes), 'VPN-SO-LISTA', 'OUTRA_P2']);
    Object.assign(loc, cifrarLinha('localidades', { vpn_nomes: nomes }));
    expect(await verificar(nome)).toEqual({ livre: false, motivo: 'firewall' });
    const body = await recusado(pedir({ nome }), 409, 'nome_duplicado');
    expect(body.motivo).toBe('firewall');
  });

  it('chamado aberto (também pela phase2 e em outra caixa); cancelado libera; concluído = firewall', async () => {
    const { taskId } = await ok(pedir());
    for (const nome of ['VPN-SP', 'vpn-sp', 'VPN-SP_P2']) {
      expect(await verificar(nome)).toEqual({ livre: false, motivo: 'chamado' });
    }
    expect(await verificar('VPN-SP2')).toEqual({ livre: true });
    expect(await verificar('VPN-S')).toEqual({ livre: true });
    const body = await recusado(pedir({ nome: 'vpn-SP' }), 409, 'nome_duplicado');
    expect(body.message).toBe('Já existe um chamado em aberto pedindo uma VPN com este nome.');

    expect((await mudar(taskId, 'concluido')).status).toBe(200);
    expect(await verificar('VPN-SP')).toEqual({ livre: false, motivo: 'firewall' });
    expect((await mudar(taskId, 'cancelado')).status).toBe(200);
    expect(await verificar('VPN-SP')).toEqual({ livre: true });
  });

  it('a phase2 da VPN nova não pode ser o nome de uma VPN pedida', async () => {
    await ok(pedir({ nome: 'X_P2' }));
    expect(await verificar('X')).toEqual({ livre: false, motivo: 'chamado' });
  });

  it('_ e % do nome não são curingas', async () => {
    await ok(pedir({ nome: 'VPNXSP' }));
    expect(await verificar('VPN_SP')).toEqual({ livre: true });
  });

  it('regra com o nome que a VPN criaria: motivo regra, só se gerar regras', async () => {
    await ok(regra({ nomeRegra: 'vpn-sp_out' }));
    expect(await verificar('VPN-SP')).toEqual({ livre: false, motivo: 'regra' });
    expect(await verificar('VPN-SP', { gerarRegras: false })).toEqual({ livre: true });
    const body = await recusado(pedir(), 409, 'nome_duplicado');
    expect(body).toMatchObject({ motivo: 'regra' });
    expect(body.message).toContain('VPN-SP_OUT');
    await ok(pedir({ gerarRegras: false }));
  });

  it('regra nova X_OUT com a VPN X em aberto: recusada só se a VPN gera as regras', async () => {
    await ok(pedir());
    for (const nomeRegra of ['VPN-SP_OUT', 'vpn-sp_in']) {
      const r = await regra({ nomeRegra });
      expect([r.status, r.body.code, r.body.motivo]).toEqual([409, 'nome_duplicado', 'chamado']);
    }
    await ok(pedir({ nome: 'SEMREGRA', gerarRegras: false }));
    await ok(regra({ nomeRegra: 'SEMREGRA_OUT' }));
  });

  it('corrida: o túnel que colide no banco vira 409 com a mensagem da VPN', async () => {
    const rpc = db().rpc.bind(db());
    vi.spyOn(db(), 'rpc').mockImplementation((nome, args) =>
      nome === 'criar_chamado' ? Promise.resolve({ data: null, error: { code: '23505' } }) : rpc(nome, args)
    );
    const r = await pedir();
    expect([r.status, r.body.message]).toEqual([409, 'Já existe um chamado em aberto pedindo uma VPN com este nome.']);
  });
});

describe('dependências', () => {
  it('VPN com rede, serviço ou túnel pendente: bloqueada, sem script nem no e-mail', async () => {
    const rede = await ok(objeto('REDE_NOVA'));
    emails.length = 0;
    const vpn = await ok(pedir({ redesRemotas: 'REDE_NOVA' }));
    expect(vpn).toMatchObject({ bloqueado: true, dependencias: [{ id: rede.taskId, numero: rede.numero }] });
    const task = await get(vpn.taskId);
    expect(task).toMatchObject({ bloqueado: true });
    expect(task).not.toHaveProperty('script');
    expect(emails[0].html).toContain('antes de aplicar esta VPN');
    expect(emails[0].html).not.toMatch(/PSK PENDENTE|config vpn|chave não está/);

    const sobre = await ok(pedir({ nome: 'V2', interfaceLocal: 'VPN-SP', redesRemotas: 'FILIAL' }));
    expect(sobre.dependencias.map((d) => d.id)).toEqual([vpn.taskId]);
    // Sem regras, a interface local não é usada: não depende.
    const livre = await ok(pedir({ nome: 'V3', interfaceLocal: 'VPN-SP', gerarRegras: false }));
    expect(livre.bloqueado).toBe(false);
  });

  it('regra com o túnel pendente: bloqueada, liberada ao concluir', async () => {
    const vpn = await ok(pedir());
    emails.length = 0;
    const r = await ok(regra({ interfaceDestino: 'VPN-SP' }));
    expect(r).toMatchObject({ bloqueado: true, dependencias: [{ id: vpn.taskId }] });
    expect(emails[0].html).toContain('criação da VPN <strong>VPN-SP</strong>');
    const daVpn = await get(vpn.taskId);
    expect(daVpn.dependentes.map((d) => d.id)).toEqual([r.taskId]);
    expect(daVpn.cascata.map((d) => d.id)).toEqual([r.taskId]);

    tarefa(r.taskId).responsavel_usuario = PAI_A;
    const cedo = await mudar(r.taskId, 'concluido');
    expect([cedo.status, cedo.body.code]).toEqual([409, 'dependencia_pendente']);
    expect(cedo.body.message).not.toContain('objeto');
    expect((await mudar(vpn.taskId, 'concluido')).status).toBe(200);
    expect(await get(r.taskId)).toMatchObject({ bloqueado: false, script: expect.stringContaining('"VPN-SP"') });
  });

  it('VIP com o túnel pendente na interface externa: bloqueado', async () => {
    const vpn = await ok(pedir());
    emails.length = 0;
    const vip = await ok(
      t({
        type: 'createObjeto',
        formType: 'vip',
        localidade: 'MATRIZ',
        nomeObj: 'VIP_VPN',
        vip: { extip: '10.99.0.1', mappedip: '10.10.0.9', extintf: 'VPN-SP', portForward: false },
      })
    );
    expect(vip.dependencias.map((d) => d.id)).toEqual([vpn.taskId]);
    expect(emails[0].html).toContain('antes de aplicar este VIP');
  });

  it('cancelar a VPN cancela a regra; o túnel sai; o e-mail diz VPN', async () => {
    const vpn = await ok(pedir());
    const r = await ok(regra({ interfaceOrigem: 'VPN-SP', interfaceDestino: 'ZONA_LAN' }));
    expect(temTunel('VPN-SP')).toBe(true);
    emails.length = 0;
    const { body } = await mudar(vpn.taskId, 'cancelado');
    expect(body.canceladosEmCascata.map((c) => c.id)).toEqual([r.taskId]);
    expect(temTunel('VPN-SP')).toBe(false);
    const html = emails.map((e) => e.html).join();
    expect(html).toContain('(VPN VPN-SP)');
    expect(html).not.toContain('objeto VPN-SP');
  });

  it('cancelar o objeto derruba a VPN e a regra que usa o túnel; o e-mail de cada um diz de quem dependia', async () => {
    const rede = await ok(objeto('REDE_NOVA'));
    const vpn = await ok(pedir({ redesRemotas: 'REDE_NOVA' }));
    const r = await ok(regra({ interfaceDestino: 'VPN-SP' }));
    emails.length = 0;
    const { body } = await mudar(rede.taskId, 'cancelado');
    expect(body.canceladosEmCascata.map((c) => c.id).sort()).toEqual([vpn.taskId, r.taskId].sort());
    expect(temTunel('VPN-SP')).toBe(false);
    const doChamado = (n) =>
      emails
        .filter((e) => e.subject.includes(`#${n} `))
        .map((e) => e.html)
        .join();
    expect(doChamado(vpn.numero)).toContain('(objeto REDE_NOVA)');
    expect(doChamado(r.numero)).toContain('(VPN VPN-SP)');
  });

  it('apagar a VPN com dependentes = 409, sem falar em objeto', async () => {
    const vpn = await ok(pedir());
    await ok(regra({ interfaceDestino: 'VPN-SP' }));
    const r = await t({ type: 'delete', taskId: vpn.taskId }, token.paiA);
    expect([r.status, r.body.code]).toEqual([409, 'tem_dependentes']);
    expect(r.body.message).not.toContain('objeto');
  });
});

describe('a chave (PSK) nunca passa pelo servidor', () => {
  it('psk mandada à mão: nem banco, nem e-mail, nem resposta, nem console', async () => {
    const SEGREDO = 'Chave-Muito-Secreta-987';
    const consoles = ['log', 'error', 'warn', 'info'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    db().log.length = 0;
    const extras = { psk: SEGREDO, psksecret: SEGREDO, chave: SEGREDO, fase1: { psk: SEGREDO } };
    const bom = await pedir(extras);
    expect(bom.status).toBe(200);
    const ruim = await pedir({ ...extras, nome: 'V2', peer: '0.0.0.0' });
    expect(ruim.status).toBe(400);
    const interno = vi.spyOn(db(), 'rpc').mockRejectedValue(new Error('falha'));
    const quebrou = await pedir({ ...extras, nome: 'V3' });
    expect(quebrou.status).toBe(500);
    interno.mockRestore();

    const tudo = JSON.stringify([
      Object.entries(db().tabelas).map(([tb, ls]) => ls.map((l) => (CAMPOS[tb] ? claro(tb, l) : l))),
      db().log,
      emails,
      bom.body,
      ruim.body,
      quebrou.body,
      (await get(bom.body.taskId)).script,
      consoles.map((c) => c.mock.calls),
    ]);
    expect(tudo).toContain('198.51.100.20'); // a varredura enxerga o que foi gravado
    expect(tudo).not.toContain(SEGREDO);
  });
});
