/*
 * T0, fase 2: a regra só com o que existe no firewall. createRegra confere cada nome contra o inventário da
 * localidade (importado do config-t0.txt), recusa nome de regra repetido (lista importada e chamados) e uma
 * localidade sem serviços (importada antes da 016); tasks.verificarNome responde em tempo real sem devolver nomes.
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

import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia } from '../cripto.js';
import { nomesForaDoInventario } from '../regra-inventario.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import localidades from '../../api/localidades.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: PAI_B, nome: 'MSP B', email: 'b@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
  filhaB: { id: 4, uuid: FILHA_B, nome: 'Cliente B', email: 'b@filha', destinataria: false, empresaPai_uuid: PAI_B },
};
const token = Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)]));

const CONFIG_T0 = fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', 'config-t0.txt'), 'utf8');

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      // Importada antes da 016: só endereços, nenhum serviço.
      { id: 12, nome: 'ANTIGA', empresa: PAI_A, filha_uuid: FILHA_A },
      // De outro cliente (sem Filha): a Filha A não vê.
      { id: 13, nome: 'DE_OUTRO', empresa: PAI_A, filha_uuid: null },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    interfaces: [{ id: 20, nome: 'port1', localidade: 'ANTIGA', empresa: PAI_A }],
    objetos: [
      cifrarLinha('objetos', {
        id: 30,
        nome: 'SO_NA_ANTIGA',
        info: 'set subnet 10.0.0.1 255.255.255.255',
        categoria: 'endereco',
        localidade: 'ANTIGA',
        empresa: PAI_A,
      }),
    ],
    tasks: [],
  });
  esquecerConferencia();
  emails.length = 0;
  const r = await chamar(localidades, {
    body: { type: 'import', localidade: 'MATRIZ', conteudo: CONFIG_T0 },
    token: token.paiA,
  });
  expect(r.status).toBe(200);
});

afterEach(() => vi.restoreAllMocks());

/** Regra válida no inventário do config-t0.txt. */
const REGRA = {
  type: 'createRegra',
  nomeRegra: 'NOVA-REGRA',
  interfaceOrigem: 'ZONA_LAN',
  interfaceDestino: 'SDWAN-INET',
  objetoorigem: 'REDE_LAN',
  objetodestino: 'all',
  porta: 'HTTPS',
  action: 'accept',
  nat: 'enable',
  localidade: 'MATRIZ',
};

const criar = (extra = {}, tk = token.filhaA) => chamar(tasks, { body: { ...REGRA, ...extra }, token: tk });
const verificar = (nome, extra = {}, tk = token.filhaA) =>
  chamar(tasks, {
    body: { type: 'verificarNome', localidade: 'MATRIZ', espaco: 'regra', nome, ...extra },
    token: tk,
  });
const tarefasDaA = () =>
  db()
    .linhas('tasks')
    .filter((t) => t.empresa_destino_uuid === PAI_A);
const scriptDe = (taskId) =>
  claro(
    'tasks',
    db()
      .linhas('tasks')
      .find((t) => t.id === taskId)
  ).script;

describe('createRegra: só o que existe no inventário', () => {
  it('aceita zona, zona SD-WAN, MAC na origem, grupo de endereço, serviço e grupo (nomes exatos), usuário e grupo', async () => {
    const r = await criar({
      interfaceOrigem: 'ZONA_LAN',
      interfaceDestino: 'virtual-wan-link',
      objetoorigem: 'REDE_LAN,IMPRESSORAS',
      objetodestino: 'SRV_WEB,GRP_SERVIDORES',
      porta: 'Web Access,APP_8443',
      objetouser: 'joao.silva',
      objetogrupo: 'VPN_USERS',
    });
    expect(r.status).toBe(200);
    const script = scriptDe(r.body.taskId);
    expect(script).toContain('    set srcintf "ZONA_LAN"');
    expect(script).toContain('    set dstintf "virtual-wan-link"');
    // Nome exato, sem MAIÚSCULAS (o contrato antigo acabou).
    expect(script).toContain('    set service "Web Access" "APP_8443"');
    expect(script).toContain('    set users "joao.silva"');
    expect(script).toContain('    set groups "VPN_USERS"');
  });

  it('aceita any, a interface com alias (o script sai sem o alias) e o objeto de um chamado ainda aberto', async () => {
    const objeto = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'PEDIDO_ABERTO', fqdn: 'x.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(objeto.status).toBe(200);
    const r = await criar({
      interfaceOrigem: 'any',
      interfaceDestino: 'port5 (alias: DMZ)',
      objetodestino: 'PEDIDO_ABERTO',
    });
    expect(r.status).toBe(200);
    expect(scriptDe(r.body.taskId)).toContain('    set dstintf "port5"');
  });

  it.each([
    ['interface inexistente', { interfaceOrigem: 'port99' }, [{ campo: 'interfaceOrigem', nomes: ['port99'] }]],
    [
      'membro de zona não é interface',
      { interfaceDestino: 'port3' },
      [{ campo: 'interfaceDestino', nomes: ['port3'] }],
    ],
    [
      'endereço inexistente',
      { objetoorigem: 'REDE_LAN,NAO_EXISTE' },
      [{ campo: 'objetoorigem', nomes: ['NAO_EXISTE'] }],
    ],
    ['MAC no destino', { objetodestino: 'IMPRESSORAS' }, [{ campo: 'objetodestino', nomes: ['IMPRESSORAS'] }]],
    ['serviço inexistente', { porta: 'HTTPS,FTP' }, [{ campo: 'porta', nomes: ['FTP'] }]],
    ['serviço em outra caixa (comparação exata)', { porta: 'https' }, [{ campo: 'porta', nomes: ['https'] }]],
    ['serviço no campo de endereço', { objetoorigem: 'HTTPS' }, [{ campo: 'objetoorigem', nomes: ['HTTPS'] }]],
    ['usuário inexistente', { objetouser: 'pedro' }, [{ campo: 'objetouser', nomes: ['pedro'] }]],
    ['usuário no campo de grupo', { objetogrupo: 'joao.silva' }, [{ campo: 'objetogrupo', nomes: ['joao.silva'] }]],
    [
      'objeto de outra localidade',
      { objetoorigem: 'SO_NA_ANTIGA' },
      [{ campo: 'objetoorigem', nomes: ['SO_NA_ANTIGA'] }],
    ],
  ])('400 objeto_inexistente: %s (nada gravado, sem e-mail)', async (_caso, extra, campos) => {
    const antes = db().linhas('tasks').length;
    const r = await criar(extra);
    expect(r).toMatchObject({ status: 400, body: { code: 'objeto_inexistente', campos } });
    expect(db().linhas('tasks')).toHaveLength(antes);
    expect(emails).toHaveLength(0);
  });

  it('a mensagem traz só os nomes que o próprio usuário enviou', async () => {
    const r = await criar({ porta: 'FTP', objetouser: 'pedro' });
    expect(r.body.message).toBe('Não encontrado no inventário desta localidade: FTP, pedro.');
    expect(r.body.message).not.toContain('HTTPS');
  });

  it('localidade sem nenhum serviço (importada antes da 016) = 409 inventario_desatualizado', async () => {
    const r = await criar({
      localidade: 'ANTIGA',
      interfaceOrigem: 'port1',
      interfaceDestino: 'any',
      objetoorigem: 'SO_NA_ANTIGA',
    });
    expect(r).toMatchObject({ status: 409, body: { code: 'inventario_desatualizado' } });
    expect(r.body.message).toContain('reimportada');
    expect(tarefasDaA()).toHaveLength(0);
  });

  it('localidade de outro cliente = 404 antes de tudo', async () => {
    const r = await criar({ localidade: 'DE_OUTRO' });
    expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
  });
});

describe('nome da regra único', () => {
  it('na lista importada, sem diferenciar maiúsculas = 409 nome_duplicado (firewall)', async () => {
    for (const nome of ['DMZ_WEB', 'dmz_web', '  Lan_Para_Internet ']) {
      const r = await criar({ nomeRegra: nome });
      expect(r).toMatchObject({
        status: 409,
        body: {
          code: 'nome_duplicado',
          motivo: 'firewall',
          message: 'Já existe uma regra com este nome neste firewall.',
        },
      });
    }
    expect(tarefasDaA()).toHaveLength(0);
  });

  it.each(['aberto', 'em_andamento', 'aguardando_cliente'])(
    'chamado %s com o mesmo nome = 409 (chamado)',
    async (status) => {
      const r1 = await criar({ nomeRegra: 'WEB-01' });
      expect(r1.status).toBe(200);
      db()
        .linhas('tasks')
        .find((t) => t.id === r1.body.taskId).status = status;
      const r2 = await criar({ nomeRegra: 'web-01' });
      expect(r2).toMatchObject({
        status: 409,
        body: {
          code: 'nome_duplicado',
          motivo: 'chamado',
          message: 'Já existe um chamado em aberto pedindo uma regra com este nome.',
        },
      });
    }
  );

  it('concluído depois da última importação = 409 (firewall); antes dela ou cancelado não bloqueia', async () => {
    const r1 = await criar({ nomeRegra: 'WEB-01' });
    const linha = db()
      .linhas('tasks')
      .find((t) => t.id === r1.body.taskId);
    const localidade = db()
      .linhas('localidades')
      .find((l) => l.id === 10);
    linha.status = 'concluido';
    linha.created_at = '2026-12-06T12:00:00Z';
    localidade.importado_em = '2026-12-06T10:00:00Z';
    expect(await criar({ nomeRegra: 'Web-01' })).toMatchObject({ status: 409, body: { motivo: 'firewall' } });
    // Concluído antes da importação: vale a lista importada (a regra não está nela).
    localidade.importado_em = '2026-12-06T13:00:00Z';
    expect((await verificar('web-01')).body).toEqual({ livre: true });
    // Sem importação nova: qualquer concluído bloqueia.
    localidade.importado_em = null;
    expect((await verificar('web-01')).body).toEqual({ livre: false, motivo: 'firewall' });
    linha.status = 'cancelado';
    expect((await criar({ nomeRegra: 'Web-01' })).status).toBe(200);
  });

  it('chamado de regra de outra Administradora ou de outra localidade não bloqueia', async () => {
    db().tabelas.tasks.push(
      { id: 900, nome: 'WEB-01', type: 'regrafw', status: 'aberto', localidade: 'MATRIZ', empresa_destino_uuid: PAI_B },
      { id: 901, nome: 'WEB-01', type: 'regrafw', status: 'aberto', localidade: 'ANTIGA', empresa_destino_uuid: PAI_A },
      // Objeto com o mesmo nome não é regra.
      { id: 902, nome: 'WEB-01', type: 'fqdn', status: 'aberto', localidade: 'MATRIZ', empresa_destino_uuid: PAI_A }
    );
    expect((await criar({ nomeRegra: 'WEB-01' })).status).toBe(200);
  });

  it('36 caracteres = 400', async () => {
    const r = await criar({ nomeRegra: 'x'.repeat(36) });
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
  });
});

describe('tasks.verificarNome', () => {
  it('livre, firewall e chamado; a resposta nunca traz nomes', async () => {
    expect((await verificar('NOVA')).body).toEqual({ livre: true });
    expect((await verificar('dmz_web')).body).toEqual({ livre: false, motivo: 'firewall' });
    // Nome com aspas da lista importada.
    expect((await verificar('regra "COM ASPAS"')).body).toEqual({ livre: false, motivo: 'firewall' });
    await criar({ nomeRegra: 'PEDIDA' });
    const r = await verificar('pedida');
    expect(r.body).toEqual({ livre: false, motivo: 'chamado' });
    expect(JSON.stringify(r.body)).not.toMatch(/PEDIDA|DMZ_WEB|LAN_PARA_INTERNET/);
  });

  it('% e _ são literais (não curingas)', async () => {
    await criar({ nomeRegra: 'A1B' });
    expect((await verificar('A_B')).body).toEqual({ livre: true });
    expect((await verificar('%')).body).toEqual({ livre: true });
  });

  it('Filha sem acesso à localidade = 404; de outra Administradora = 404; Administradora = 403', async () => {
    expect((await verificar('X', { localidade: 'DE_OUTRO' })).status).toBe(404);
    expect((await verificar('X', { localidade: 'NAO_EXISTE' })).status).toBe(404);
    // A Filha B pergunta pela MATRIZ da Pai B (a dela): não enxerga a lista da Pai A.
    expect((await verificar('DMZ_WEB', {}, token.filhaB)).body).toEqual({ livre: true });
    expect((await verificar('X', {}, token.paiA)).status).toBe(403);
  });

  it('espaço desconhecido = 400', async () => {
    expect((await verificar('X', { espaco: 'usuario' })).status).toBe(400);
  });
});

describe('nomesForaDoInventario (unidade)', () => {
  const inventario = {
    interfaces: [
      { nome: 'port1', tipo: 'interface', membros: [] },
      { nome: 'ZONA', tipo: 'zona', membros: [] },
    ],
    objetos: [
      { nome: 'A', info: 'set subnet 1.1.1.1 255.255.255.255', categoria: 'endereco' },
      { nome: 'MAC', info: 'set macaddr "aa"', categoria: 'endereco' },
      // Linha anterior à 016, sem categoria: endereço.
      { nome: 'LEGADO', info: 'set fqdn "x"' },
      { nome: 'S', info: 'TCP 1', categoria: 'servico' },
    ],
  };
  it('interfaces sem o alias, any sempre; listas com espaços e itens repetidos', () => {
    expect(
      nomesForaDoInventario(
        {
          interfaceOrigem: 'port1 (alias: OUTRO)',
          interfaceDestino: 'any',
          objetoorigem: ' A , MAC, LEGADO ',
          objetodestino: 'A, MAC, MAC',
          porta: 'S',
        },
        inventario
      )
    ).toEqual([{ campo: 'objetodestino', nomes: ['MAC'] }]);
  });
});

describe('createRegra: log e status da regra', () => {
  const linha = (taskId) =>
    db()
      .linhas('tasks')
      .find((t) => t.id === taskId);

  it.each([
    ['padrão (sem os campos): eventos de segurança e habilitada', {}, 'utm', true],
    ['log desligado, habilitada', { logTodo: false, habilitada: true }, 'utm', true],
    ['log ligado, habilitada', { logTodo: true, habilitada: true }, 'all', true],
    ['log desligado, desabilitada', { logTodo: false, habilitada: false }, 'utm', false],
    ['log ligado, desabilitada', { logTodo: true, habilitada: false }, 'all', false],
  ])('%s', async (_caso, extra, log, habilitada) => {
    const r = await criar(extra);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // Gravado em texto (não é sensível): log_trafego all|utm e habilitada true|false.
    expect(linha(r.body.taskId)).toMatchObject({ log_trafego: log, habilitada });
    const script = scriptDe(r.body.taskId);
    expect(script).toContain(`    set logtraffic ${log}\n    set status ${habilitada ? 'enable' : 'disable'}`);
    // get (Administradora e cliente) e list devolvem os dois.
    const get = await chamar(tasks, { body: { type: 'get', taskId: r.body.taskId }, token: token.paiA });
    expect(get.body.task).toMatchObject({ log_trafego: log, habilitada });
    const lista = await chamar(tasks, { body: { type: 'list' }, token: token.filhaA });
    expect(lista.body.tasks.find((t) => t.id === r.body.taskId)).toMatchObject({ habilitada });
    // E-mail para a Administradora com o log e o status.
    const html = emails.at(-1).html;
    expect(html).toContain(log === 'all' ? 'Todas as sessões' : 'Eventos de segurança');
    expect(html).toContain(habilitada ? 'Habilitada' : 'Desabilitada');
  });

  it.each([
    ['logTodo texto', { logTodo: 'sim' }],
    ['habilitada texto', { habilitada: 'disable' }],
  ])('%s: 400, nada gravado', async (_caso, extra) => {
    const antes = db().linhas('tasks').length;
    const r = await criar(extra);
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(db().linhas('tasks')).toHaveLength(antes);
  });
});
