/*
 * Testes dos 5 endpoints com um Supabase falso em memória (sem banco real, sem e-mail real).
 * Foco: isolamento entre empresas (o tenant vem do token, nunca do body), papéis e os bugs
 * corrigidos nesta fase (S2-S6, B3, B8, B9).
 */
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails } = vi.hoisted(() => ({ banco: { atual: null }, emails: [] }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  // Lote (012): um e-mail por destinatário, cada um passa pelo enviarEmail falso (mesma lista `emails`).
  enviarEmails: vi.fn(async (lista) => {
    const { enviarEmail } = await import('../mailer.js');
    const ids = [];
    for (const msg of lista) ids.push((await enviarEmail(msg)).id);
    return { ids };
  }),
  // Devolve um id falso, como o do Resend.
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { assinarReset } from '../auth.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia } from '../cripto.js';
import { buildObjetoScript, buildPolicyScript } from '../fortios/script.js';
import { garantirInventarioDeRegra } from '../test/inventario-regra.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import account from '../../api/account.js';
import tasksHandler from '../../api/tasks.js';
import localidades from '../../api/localidades.js';
import interfaces from '../../api/interfaces.js';
import objetos from '../../api/objetos.js';

const db = () => banco.atual;

/**
 * T0 fase 2: createRegra só aceita o que existe no inventário. Os testes daqui abrem regras com port1/any, `all`,
 * SRV_A e HTTPS: o inventário de regra entra na localidade da Pai da sessão só na hora (sem mexer nas contagens
 * dos outros testes). Os casos da validação em si estão em regra-inventario.test.js.
 */
const tasks = async (req, res) => {
  if (req.body?.type === 'createRegra' && req.body.localidade === 'MATRIZ') {
    for (const pai of [PAI_A, PAI_B]) garantirInventarioDeRegra(db(), pai, 'MATRIZ');
  }
  return tasksHandler(req, res);
};
const hash = (s) => bcrypt.hashSync(s, 4);

// uuids válidos: o zod de `filhas` (localidades) aceita só uuid.
const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';
const ORFA = 'cccccccc-2222-4000-8000-0000000000c0';

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: PAI_B, nome: 'MSP B', email: 'b@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: {
    id: 3,
    uuid: FILHA_A,
    nome: 'Cliente A',
    email: 'a@filha',
    destinataria: false,
    empresaPai_uuid: PAI_A,
  },
  filhaB: {
    id: 4,
    uuid: FILHA_B,
    nome: 'Cliente B',
    email: 'b@filha',
    destinataria: false,
    empresaPai_uuid: PAI_B,
  },
  orfa: { id: 5, uuid: ORFA, nome: 'Órfã', email: 'o@filha', destinataria: false, empresaPai_uuid: null },
};
const SENHA = 'senha-forte';
const HASH = hash(SENHA);

const token = Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)]));

function semear() {
  db().reset({
    // Impressões das chaves de teste (010): sem elas, toda escrita cifrada dá 500 configuracao.
    cripto_chaves: linhasCriptoChaves(),
    empresas: Object.values(EMPRESAS).map((e) => ({ ...e, senha: HASH, isDemo: false })),
    // 012: o proprietário de cada empresa, como o migrar-usuarios cria (mesmo id, e-mail e senha).
    usuarios: proprietariosDe(Object.values(EMPRESAS).map((e) => ({ ...e, senha: HASH }))),
    localidades: [
      // Migration 008: cada localidade pertence a uma Filha (filha_uuid); sem Filha, nenhuma Filha vê.
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
      { id: 12, nome: 'SO-B', empresa: PAI_B, filha_uuid: null },
    ],
    interfaces: [
      { id: 20, nome: 'port1', localidade: 'MATRIZ', empresa: PAI_A },
      { id: 21, nome: 'port9', localidade: 'MATRIZ', empresa: PAI_B },
    ],
    objetos: [
      { id: 30, nome: 'SRV_A', info: 'set subnet 10.0.0.1 255.255.255.255', localidade: 'MATRIZ', empresa: PAI_A },
      { id: 31, nome: 'SRV_B', info: 'set subnet 10.9.0.1 255.255.255.255', localidade: 'MATRIZ', empresa: PAI_B },
    ],
    tasks: [
      {
        id: 1,
        created_at: '2026-01-01',
        nome: 'T-A',
        status: 'aberto',
        script: 'SCRIPT-A',
        script_formato: 'html',
        localidade: 'MATRIZ',
        empresa_origem_uuid: FILHA_A,
        empresa_destino_uuid: PAI_A,
        // 015: o status só muda com responsável (o proprietário da Administradora).
        responsavel_usuario: PAI_A,
      },
      {
        id: 2,
        created_at: '2026-01-02',
        nome: 'T-B',
        status: 'aberto',
        script: 'SCRIPT-B',
        script_formato: 'html',
        localidade: 'MATRIZ',
        empresa_origem_uuid: FILHA_B,
        empresa_destino_uuid: PAI_B,
      },
    ],
  });
  emails.length = 0;
}

beforeEach(semear);

const regra = {
  nomeRegra: 'R1',
  porta: 'HTTPS',
  interfaceOrigem: 'port1 (alias: WAN)',
  interfaceDestino: 'any',
  objetoorigem: 'SRV_A',
  objetodestino: 'all',
  action: 'accept',
  nat: 'enable',
  localidade: 'MATRIZ',
};

describe('autenticação e papéis', () => {
  it.each([
    [tasks, 'list'],
    [localidades, 'list'],
    [interfaces, 'list'],
    [objetos, 'list'],
    [account, 'me'],
  ])('sem token = 401 (%#)', async (handler, type) => {
    expect((await chamar(handler, { body: { type, localidade: 'MATRIZ' } })).status).toBe(401);
  });

  // updateStatus: desde a 014 o Admin do cliente também muda (server/actions/cliente-status.test.js).
  it.each([
    [tasks, { type: 'delete', taskId: 1 }],
    [localidades, { type: 'import', localidade: 'MATRIZ', conteudo: 'x' }],
    [localidades, { type: 'create', nome: 'NOVA', filha: FILHA_A }],
    [localidades, { type: 'update', nome: 'MATRIZ', novoNome: 'X', filha: FILHA_A }],
    [localidades, { type: 'rename', oldName: 'MATRIZ', newName: 'X' }],
    [localidades, { type: 'delete', nome: 'MATRIZ' }],
    [interfaces, { type: 'create', localidade: 'MATRIZ', nome: 'port2' }],
    [interfaces, { type: 'rename', localidade: 'MATRIZ', oldName: 'port1', newName: 'p' }],
    [interfaces, { type: 'delete', localidade: 'MATRIZ', nome: 'port1' }],
  ])('Filha recebe 403 em ação de Pai (%#)', async (handler, body) => {
    expect((await chamar(handler, { body, token: token.filhaA })).status).toBe(403);
  });

  it('Pai recebe 403 ao criar tarefa e ao verificar nome (T0 fase 2)', async () => {
    expect((await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.paiA })).status).toBe(403);
    const verificar = { type: 'verificarNome', localidade: 'MATRIZ', espaco: 'regra', nome: 'R1' };
    expect((await chamar(tasks, { body: verificar, token: token.paiA })).status).toBe(403);
  });
});

describe('isolamento entre Pais (uuid de outra empresa no body é ignorado)', () => {
  const outra = { uuid: PAI_B, empresa: PAI_B, empresaPai: PAI_B, destinataria: true };

  it('tasks.list só traz as tarefas da Pai A', async () => {
    const r = await chamar(tasks, { body: { type: 'list', ...outra }, token: token.paiA });
    expect(r.body.tasks.map((t) => t.id)).toEqual([1]);
  });

  it('tasks.get de tarefa da Pai B = 404', async () => {
    expect((await chamar(tasks, { body: { type: 'get', taskId: 2, ...outra }, token: token.paiA })).status).toBe(404);
  });

  it('tasks.updateStatus de tarefa da Pai B = 404 e nada muda (S2)', async () => {
    const r = await chamar(tasks, {
      body: { type: 'updateStatus', taskId: 2, status: 'cancelado' },
      token: token.paiA,
    });
    expect(r.status).toBe(404);
    expect(
      db()
        .linhas('tasks')
        .find((t) => t.id === 2).status
    ).toBe('aberto');
  });

  it('tasks.delete de tarefa da Pai B = 404 e nada é apagado', async () => {
    expect((await chamar(tasks, { body: { type: 'delete', taskId: 2 }, token: token.paiA })).status).toBe(404);
    expect(db().linhas('tasks')).toHaveLength(2);
  });

  it('localidades, interfaces e objetos: só da Pai A', async () => {
    const loc = await chamar(localidades, { body: { type: 'list', ...outra }, token: token.paiA });
    expect(loc.body).toEqual([{ nome: 'MATRIZ', filha: { uuid: FILHA_A, nome: 'Cliente A' } }]);
    const ifs = await chamar(interfaces, { body: { type: 'list', localidade: 'MATRIZ', ...outra }, token: token.paiA });
    expect(ifs.body.map((i) => i.nome)).toEqual(['port1']);
    const objs = await chamar(objetos, { body: { type: 'list', localidade: 'MATRIZ', ...outra }, token: token.paiA });
    expect(objs.body.map((o) => o.nome)).toEqual(['SRV_A']);
  });

  it('import numa localidade que só existe na Pai B = 404 e nada é apagado (S3)', async () => {
    const antes = structuredClone(db().tabelas);
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'SO-B', conteudo: 'config system zone\n edit "Z"\n next\nend', ...outra },
      token: token.paiA,
    });
    expect(r.status).toBe(404);
    expect(db().tabelas.interfaces).toEqual(antes.interfaces);
    expect(db().tabelas.objetos).toEqual(antes.objetos);
  });

  it('import com o mesmo nome de localidade só mexe na Pai A', async () => {
    const r = await chamar(localidades, {
      body: {
        type: 'import',
        localidade: 'MATRIZ',
        conteudo: 'config system zone\n edit "ZONA_NOVA"\n next\nend',
        ...outra,
      },
      token: token.paiA,
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, contagem: { zonas: 1, interfaces: 0, enderecos: 0 } });
    const ifs = db().linhas('interfaces');
    expect(ifs.filter((i) => i.empresa === PAI_A).map((i) => i.nome)).toEqual(['ZONA_NOVA']);
    expect(ifs.filter((i) => i.empresa === PAI_B).map((i) => i.nome)).toEqual(['port9']);
    expect(
      db()
        .linhas('objetos')
        .filter((o) => o.empresa === PAI_B)
    ).toHaveLength(1);
  });

  it('rename e delete de localidade não alcançam a Pai B', async () => {
    expect(
      (await chamar(localidades, { body: { type: 'rename', oldName: 'SO-B', newName: 'X' }, token: token.paiA })).status
    ).toBe(404);
    await chamar(localidades, { body: { type: 'delete', nome: 'MATRIZ', ...outra }, token: token.paiA });
    expect(
      db()
        .linhas('localidades')
        .map((l) => `${l.empresa}/${l.nome}`)
    ).toEqual([`${PAI_B}/MATRIZ`, `${PAI_B}/SO-B`]);
    expect(
      db()
        .linhas('interfaces')
        .map((i) => i.empresa)
    ).toEqual([PAI_B]);
  });

  it('Filha lê a rede da própria Pai, nunca da Pai do body', async () => {
    const r = await chamar(objetos, {
      body: { type: 'list', localidade: 'MATRIZ', empresa: PAI_B },
      token: token.filhaA,
    });
    expect(r.body.map((o) => o.nome)).toEqual(['SRV_A']);
  });

  it('Filha sem Pai = 403', async () => {
    expect((await chamar(localidades, { body: { type: 'list' }, token: token.orfa })).status).toBe(403);
  });
});

describe('tasks', () => {
  it('lista vazia = 200 com [] (B3)', async () => {
    db().reset({ ...db().tabelas, tasks: [] });
    const r = await chamar(tasks, { body: { type: 'list' }, token: token.paiA });
    expect(r).toMatchObject({ status: 200, body: { tasks: [] } });
  });

  it('Admin do cliente recebe o script (014); Pai recebe', async () => {
    const f = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.filhaA });
    expect(f.body.task.script).toBe('SCRIPT-A');
    const p = await chamar(tasks, { body: { type: 'get', taskId: '1' }, token: token.paiA });
    expect(p.body.task.script).toBe('SCRIPT-A');
  });

  it('updateStatus valida o status', async () => {
    const r = await chamar(tasks, { body: { type: 'updateStatus', taskId: 1, status: 'qualquer' }, token: token.paiA });
    expect(r.status).toBe(400);
    const ok = await chamar(tasks, {
      body: { type: 'updateStatus', taskId: 1, status: 'concluido' },
      token: token.paiA,
    });
    expect(ok.status).toBe(200);
    expect(
      db()
        .linhas('tasks')
        .find((t) => t.id === 1).status
    ).toBe('concluido');
  });

  it('createRegra: destino = Pai do banco, mesmo com empresaPai de outra no body (S4)', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, uuid: FILHA_B, empresaPai: PAI_B },
      token: token.filhaA,
    });
    expect(r).toMatchObject({ status: 200, body: { message: 'Regra de firewall enviada.' } });
    expect(r.body.taskId).toEqual(expect.any(Number));
    const nova = claro('tasks', db().linhas('tasks').at(-1));
    expect(nova).toMatchObject({
      type: 'regrafw',
      status: 'aberto',
      autor: 'a@filha',
      empresa_origem_uuid: FILHA_A,
      empresa_destino_uuid: PAI_A,
      empresa_destino: 'MSP A',
      interface_origem: 'port1',
      nat: 1,
      acao: 1,
    });
    expect(nova.script).toContain('    set srcintf "port1"');
    expect(nova.script_formato).toBe('texto');
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('a@pai');
  });

  it('createRegra sem desc funciona (B8)', async () => {
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r.status).toBe(200);
  });

  it('createRegra: campo obrigatório faltando = 400 com mensagem', async () => {
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra, porta: '' }, token: token.filhaA });
    expect(r).toMatchObject({ status: 400, body: { message: 'Informe a porta.' } });
  });

  it('e-mail escapa o HTML dos valores', async () => {
    await chamar(tasks, {
      body: { type: 'createRegra', ...regra, obs: '<script>alert(1)</script>' },
      token: token.filhaA,
    });
    expect(emails[0].html).not.toContain('<script>');
    expect(emails[0].html).toContain('&lt;script&gt;');
  });

  it('falha no e-mail não vira erro: a tarefa já foi gravada', async () => {
    const { enviarEmail } = await import('../mailer.js');
    enviarEmail.mockRejectedValueOnce(
      Object.assign(new Error('API key is invalid'), { code: 'validation_error', status: 403 })
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r).toMatchObject({ status: 200, body: { message: 'Regra de firewall enviada.' } });
    expect(db().linhas('tasks')).toHaveLength(3);
    expect(log.mock.calls.flat().join(' ')).toContain(
      '[tasks] createRegra: tarefa gravada, mas o e-mail falhou (validation_error, status 403)'
    );
    expect(emails).toHaveLength(0);
    expect(enviarEmail.mock.calls.at(-1)[0].tipo).toBe('nova_tarefa');
    log.mockRestore();
  });

  it('createObjeto ip grava máscara numérica e o objeto no inventário da Pai', async () => {
    const r = await chamar(tasks, {
      body: {
        type: 'createObjeto',
        formType: 'ip',
        nomeObj: 'NOVO',
        ip: '10.1.0.0',
        masc: '/24',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });
    expect(r.status).toBe(200);
    expect(claro('tasks', db().linhas('tasks').at(-1))).toMatchObject({ type: 'ip', mascara: 24, ip: '10.1.0.0' });
    expect(claro('objetos', db().linhas('objetos').at(-1))).toMatchObject({
      nome: 'NOVO',
      info: 'set subnet 10.1.0.0 255.255.255.0',
      empresa: PAI_A,
    });
  });

  it('createObjeto fqdn não usa máscara (B9)', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'SITE', fqdn: 'a.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(r.status).toBe(200);
    expect(db().linhas('tasks').at(-1)).toMatchObject({ type: 'fqdn', mascara: null });
  });

  it('createObjeto duplicado na localidade da Pai = 409', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'SRV_A', fqdn: 'a.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(r.status).toBe(409);
  });

  it('createObjeto ip inválido = 400', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'ip', nomeObj: 'X', ip: '999.1.1.1', masc: '/24', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(r.status).toBe(400);
  });
});

describe('localidades e interfaces', () => {
  it('create e rename checam duplicidade (409)', async () => {
    expect(
      (await chamar(localidades, { body: { type: 'create', nome: 'MATRIZ', filha: FILHA_A }, token: token.paiA }))
        .status
    ).toBe(409);
    expect(
      (await chamar(localidades, { body: { type: 'create', nome: 'FILIAL', filha: FILHA_A }, token: token.paiA }))
        .status
    ).toBe(200);
    expect(
      (await chamar(localidades, { body: { type: 'rename', oldName: 'FILIAL', newName: 'MATRIZ' }, token: token.paiA }))
        .status
    ).toBe(409);
    expect(
      (await chamar(interfaces, { body: { type: 'create', localidade: 'MATRIZ', nome: 'port1' }, token: token.paiA }))
        .status
    ).toBe(409);
  });

  it('import acima de 4 MB = 413', async () => {
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'MATRIZ', conteudo: 'x'.repeat(4 * 1024 * 1024 + 1) },
      token: token.paiA,
    });
    expect(r.status).toBe(413);
  });

  it('import sem nada reconhecível = 400 e nada é apagado', async () => {
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'MATRIZ', conteudo: 'texto qualquer' },
      token: token.paiA,
    });
    expect(r.status).toBe(400);
    expect(db().linhas('interfaces')).toHaveLength(2);
  });
});

describe('account', () => {
  it('login devolve um token de sessão que funciona', async () => {
    const r = await chamar(account, { body: { type: 'login', username: 'a@pai', password: SENHA } });
    expect(r.body).toMatchObject({
      success: true,
      uuid: PAI_A,
      destinataria: true,
      empresaPai_uuid: null,
      nome: 'MSP A',
    });
    const me = await chamar(account, { body: { type: 'me' }, token: r.body.token });
    expect(me.body).toMatchObject({
      papel: 'pai',
      filhas: [{ uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', localidades: 1 }],
      pai: null,
    });
  });

  it('login com senha ou e-mail errado = 401 com a mesma mensagem', async () => {
    const r1 = await chamar(account, { body: { type: 'login', username: 'a@pai', password: 'errada' } });
    const r2 = await chamar(account, { body: { type: 'login', username: 'nao@existe', password: 'x' } });
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r1.body.message).toBe(r2.body.message);
  });

  it('me da Filha traz a Pai', async () => {
    const me = await chamar(account, { body: { type: 'me' }, token: token.filhaA });
    expect(me.body).toMatchObject({ papel: 'filha', pai: { nome: 'MSP A', email: 'a@pai' }, filhas: [] });
  });

  it('forgotPassword responde igual para e-mail existente e inexistente', async () => {
    const r1 = await chamar(account, { body: { type: 'forgotPassword', email: 'nao@existe' } });
    expect(emails).toHaveLength(0);
    const r2 = await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' } });
    expect(emails).toHaveLength(1);
    expect(r1.body).toEqual(r2.body);
    expect(r1.status).toBe(200);
    expect(emails[0].html).toContain('/reset-password?token=');
  });

  it('forgotPassword manda versão em texto com o link e loga o resultado sem token nem e-mail inteiro', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const r = await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' } });
    expect(r.status).toBe(200);
    const { text } = emails[0];
    const link = text.match(/https?:\/\/\S+\/reset-password\?token=\S+/)?.[0];
    expect(link).toBeTruthy();
    expect(text).not.toContain('<');
    const linha = log.mock.calls.flat().join(' ');
    expect(linha).toContain('[account] forgotPassword: enviado para a***@pai');
    expect(linha).toContain('[account] forgotPassword: enviado para a***@pai id=falso-id');
    expect(emails[0].tipo).toBe('reset_senha');
    expect(linha).not.toContain('token=');
    expect(linha).not.toContain('a@pai');
    log.mockRestore();
  });

  it('forgotPassword sem conta única loga o motivo e responde igual', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r0 = await chamar(account, { body: { type: 'forgotPassword', email: 'nao@existe' } });
    // 012: quem recupera a senha é o usuário. Uma empresa ainda sem usuário (não migrada) não tem conta.
    await db()
      .from('empresas')
      .insert([{ id: 90, uuid: 'sem-usuario', nome: 'Sem', email: 'sem@x', senha: hash('x'), destinataria: true }]);
    const r2 = await chamar(account, { body: { type: 'forgotPassword', email: 'sem@x' } });
    expect(emails).toHaveLength(0);
    expect(r0.body).toEqual(r2.body);
    const linhas = warn.mock.calls.flat();
    expect(linhas).toContain('[account] forgotPassword: nenhuma conta única para na***@existe (0 linhas)');
    expect(linhas).toContain('[account] forgotPassword: nenhuma conta única para se***@x (0 linhas)');
    warn.mockRestore();
  });

  it('forgotPassword: falha no envio loga code, status e message do Resend e responde igual', async () => {
    const { enviarEmail } = await import('../mailer.js');
    enviarEmail.mockRejectedValueOnce(
      Object.assign(new Error('You can only send 100 emails per day'), { code: 'daily_quota_exceeded', status: 429 })
    );
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' } });
    expect(r.status).toBe(200);
    expect(erro.mock.calls.flat().join(' ')).toContain(
      '[account] forgotPassword: falha ao enviar para a***@pai code=daily_quota_exceeded status=429 message="You can only send 100 emails per day"'
    );
    erro.mockRestore();
  });

  it('regiao devolve o país do header da Vercel, sem login', async () => {
    const r = await chamar(account, { body: { type: 'regiao' }, headers: { 'x-vercel-ip-country': 'US' } });
    expect(r).toMatchObject({ status: 200, body: { pais: 'US' } });
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('regiao sem o header (vercel dev) ou com valor estranho devolve pais null', async () => {
    const sem = await chamar(account, { body: { type: 'regiao' } });
    expect(sem).toMatchObject({ status: 200, body: { pais: null } });
    for (const valor of ['br', 'BRA', 'XX1', '', 'B']) {
      const r = await chamar(account, { body: { type: 'regiao' }, headers: { 'x-vercel-ip-country': valor } });
      expect(r.body).toEqual({ pais: null });
    }
  });

  it('token de login não serve para trocar a senha (S6)', async () => {
    const r = await chamar(account, { body: { type: 'setNewPassword', token: token.paiA, newPassword: 'nova-senha' } });
    expect(r.status).toBe(400);
    const v = await chamar(account, { body: { type: 'validateResetToken', token: token.paiA } });
    expect(v.body).toEqual({ valid: false });
  });

  it('link de reset vale uma vez só', async () => {
    const reset = assinarReset({ uuid: PAI_A, senhaHash: HASH });
    expect((await chamar(account, { body: { type: 'validateToken', token: reset } })).body).toEqual({ valid: true });

    const r1 = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: 'nova-senha' } });
    expect(r1.status).toBe(200);
    const r2 = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: 'outra-senha' } });
    expect(r2.status).toBe(400);

    const login = await chamar(account, { body: { type: 'login', username: 'a@pai', password: 'nova-senha' } });
    expect(login.body.success).toBe(true);
  });

  it('setNewPassword valida o tamanho no servidor', async () => {
    const reset = assinarReset({ uuid: PAI_A, senhaHash: HASH });
    const r = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: '123' } });
    expect(r).toMatchObject({ status: 400, body: { message: 'A senha deve ter pelo menos 8 caracteres.' } });
  });
});

/* ------------------------------------------------------------------ */
/* Fase 2                                                              */
/* ------------------------------------------------------------------ */

/** 25 tarefas da Pai A: créditos em datas diferentes e 3 empatadas no mesmo created_at. */
function semearMuitasTarefas() {
  const base = db().tabelas;
  const muitas = Array.from({ length: 25 }, (_, i) => ({
    id: 100 + i,
    created_at: i < 3 ? '2026-03-01T10:00:00.123456+00:00' : `2026-02-${String(i).padStart(2, '0')}T08:00:00+00:00`,
    nome: i === 7 ? 'Regra 100%_ok' : i === 8 ? 'Regra 100 ok' : `T${i}`,
    localidade: i % 2 ? 'MATRIZ' : 'FILIAL',
    empresa_origem: i === 9 ? 'Cliente Especial' : 'Cliente A',
    type: 'regrafw',
    status: i % 4 === 0 ? 'concluido' : 'aberto',
    script: 'SEGREDO',
    empresa_origem_uuid: FILHA_A,
    empresa_destino_uuid: PAI_A,
  }));
  db().reset({ ...base, tasks: [...base.tasks, ...muitas] });
}

const listar = (body, tk = token.paiA) => chamar(tasks, { body: { type: 'list', ...body }, token: tk });

describe('tasks.list: paginação, filtros e contagens (B19)', () => {
  beforeEach(semearMuitasTarefas);

  it('primeira página: 20 por padrão, em created_at desc/id desc, com cursor e contagens', async () => {
    const r = await listar({});
    expect(r.status).toBe(200);
    expect(r.body.tasks).toHaveLength(20);
    expect(r.body.tasks.slice(0, 3).map((t) => t.id)).toEqual([102, 101, 100]);
    expect(r.body.nextCursor).toEqual(expect.any(String));
    expect(r.body.counts).toEqual({
      aberto: 19,
      em_andamento: 0,
      aguardando_cliente: 0,
      concluido: 7,
      cancelado: 0,
      total: 26,
      // 015: só o chamado 1 da semente tem responsável (o proprietário, que é quem chama).
      meus: 1,
      semResponsavel: 25,
    });
    expect(r.body.tasks[0]).not.toHaveProperty('script');
    expect(Object.keys(r.body.tasks[0]).sort()).toEqual(
      [
        'bloqueado',
        'created_at',
        'criadaComIa',
        'empresa_origem',
        'id',
        'localidade',
        'naoLida',
        'nome',
        'responsavel',
        'status',
        'type',
      ].sort()
    );
  });

  it('percorre todas as páginas sem repetir nem pular, inclusive com created_at empatado', async () => {
    const vistos = [];
    let cursor = null;
    let paginas = 0;
    do {
      const r = await listar({ limite: 2, ...(cursor ? { cursor } : {}) });
      if (paginas > 0) expect(r.body).not.toHaveProperty('counts');
      vistos.push(...r.body.tasks.map((t) => t.id));
      cursor = r.body.nextCursor;
      paginas++;
    } while (cursor && paginas < 50);
    expect(vistos).toHaveLength(26);
    expect(new Set(vistos).size).toBe(26);
    expect(cursor).toBeNull();
  });

  it('filtro por status', async () => {
    const r = await listar({ status: 'concluido', limite: 50 });
    expect(r.body.tasks).toHaveLength(7);
    expect(r.body.tasks.every((t) => t.status === 'concluido')).toBe(true);
  });

  it('busca trata % e _ como texto (não curinga)', async () => {
    const r = await listar({ busca: '100%_' });
    expect(r.body.tasks.map((t) => t.nome)).toEqual(['Regra 100%_ok']);
  });

  it('busca em nome, localidade e (só para a Pai) empresa solicitante', async () => {
    expect((await listar({ busca: 'especial' })).body.tasks.map((t) => t.id)).toEqual([109]);
    expect((await listar({ busca: 'FILIAL', limite: 50 })).body.tasks).toHaveLength(13);
    expect((await listar({ busca: 'especial' }, token.filhaA)).body.tasks).toEqual([]);
  });

  it('busca com aspas, vírgula e parênteses não quebra o filtro', async () => {
    const r = await listar({ busca: 'a"b,c)(d\\' });
    expect(r).toMatchObject({ status: 200, body: { tasks: [] } });
  });

  it('cursor inválido e limite fora da faixa = 400', async () => {
    expect((await listar({ cursor: 'lixo' })).status).toBe(400);
    expect((await listar({ cursor: Buffer.from('2026-01-01|1 or 1=1').toString('base64url') })).status).toBe(400);
    expect((await listar({ limite: 51 })).status).toBe(400);
    expect((await listar({ limite: 0 })).status).toBe(400);
    expect((await listar({ status: 'qualquer' })).status).toBe(400);
  });

  it('a Filha só conta e lista as próprias tarefas', async () => {
    const r = await listar({}, token.filhaB);
    expect(r.body.tasks.map((t) => t.id)).toEqual([2]);
    expect(r.body.counts.total).toBe(1);
  });
});

describe('tasks: script em texto, escape e validação (S7, S8)', () => {
  it('nome com aspas gera set name "a\\"b" e a tarefa é gravada como texto', async () => {
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra, nomeRegra: 'a"b' }, token: token.filhaA });
    expect(r.status).toBe(200);
    const nova = claro('tasks', db().linhas('tasks').at(-1));
    expect(nova.script).toContain('set name "a\\"b"');
    expect(nova.script).not.toContain('<span');
    expect(nova.script_formato).toBe('texto');
  });

  it.each([
    ['nomeRegra', 'A\nset action accept', 'O nome da regra não pode ter quebra de linha nem caracteres de controle.'],
    ['desc', 'linha 1\r\nlinha 2', 'A descrição não pode ter quebra de linha nem caracteres de controle.'],
    ['objetoorigem', 'a\u0000b', 'O objeto de origem não pode ter quebra de linha nem caracteres de controle.'],
  ])('%s com quebra de linha ou controle = 400 com mensagem clara', async (campo, valor, mensagem) => {
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra, [campo]: valor }, token: token.filhaA });
    expect(r).toMatchObject({ status: 400, body: { message: mensagem } });
    expect(db().linhas('tasks')).toHaveLength(2);
  });

  it('a observação aceita várias linhas (não vai para o script)', async () => {
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra, obs: 'a\nb' }, token: token.filhaA });
    expect(r.status).toBe(200);
  });

  it('limites de nome do FortiOS: policy 35, objeto 79', async () => {
    const longa = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, nomeRegra: 'x'.repeat(36) },
      token: token.filhaA,
    });
    expect(longa).toMatchObject({
      status: 400,
      body: { message: 'O nome da regra deve ter no máximo 35 caracteres.' },
    });
    const obj = (nomeObj) =>
      chamar(tasks, {
        body: { type: 'createObjeto', formType: 'fqdn', nomeObj, fqdn: 'a.com', localidade: 'MATRIZ' },
        token: token.filhaA,
      });
    expect((await obj('o'.repeat(79))).status).toBe(200);
    expect((await obj('p'.repeat(80))).status).toBe(400);
  });

  it('e-mail leva o script em texto escapado num <pre>', async () => {
    await chamar(tasks, { body: { type: 'createRegra', ...regra, nomeRegra: '<b>"x"' }, token: token.filhaA });
    expect(emails[0].html).toContain('set name &quot;&lt;b&gt;\\&quot;x\\&quot;&quot;');
    expect(emails[0].html).not.toContain('<b>');
  });

  it('get: a Pai e o Admin do cliente (014) recebem script_formato; o cliente nunca recebe os uuids', async () => {
    const p = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.paiA });
    expect(p.body.task).toHaveProperty('script_formato');
    const f = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.filhaA });
    expect(f.body.task).toHaveProperty('script');
    expect(f.body.task).toHaveProperty('script_formato');
    expect(f.body.task).not.toHaveProperty('empresa_origem_uuid');
    expect(f.body.task).not.toHaveProperty('empresa_destino_uuid');
  });

  it('busca a Filha e a Pai numa consulta só', async () => {
    db().log.length = 0;
    await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    const empresas = db().log.filter((l) => l.tabela === 'empresas');
    expect(empresas).toHaveLength(1);
    expect(empresas[0].filtros).toEqual([['uuid', [FILHA_A, PAI_A]]]);
  });

  it('Pai mudou no banco depois do login: a sessão segue o banco (012), sem dados da Pai antiga, e nada é gravado', async () => {
    db()
      .linhas('empresas')
      .find((e) => e.uuid === FILHA_A).empresaPai_uuid = PAI_B;
    // O papel e a Pai vêm do banco a cada requisição: a localidade MATRIZ da Pai B não é desta Filha (404).
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    expect(db().linhas('tasks')).toHaveLength(2);
    expect(emails).toHaveLength(0);
  });
});

describe('objetos criados por tarefa (B14)', () => {
  const criarGrupo = (nomeObj = 'GRP_NOVO') =>
    chamar(tasks, {
      body: {
        type: 'createObjeto',
        formType: 'addressGroup',
        nomeObj,
        // Só membros do inventário (T0 fase 3: o servidor confere); vazios e repetidos saem.
        membros: 'SRV_A, ,  SRV_A ',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });

  it('grava origem tarefa, tarefa_id e set member no formato do import', async () => {
    const r = await criarGrupo();
    expect(r.status).toBe(200);
    const objeto = claro('objetos', db().linhas('objetos').at(-1));
    expect(objeto).toMatchObject({
      nome: 'GRP_NOVO',
      info: 'set member SRV_A',
      origem: 'tarefa',
      tarefa_id: r.body.taskId,
      empresa: PAI_A,
    });
    expect(claro('tasks', db().linhas('tasks').at(-1))).toMatchObject({
      membros: 'SRV_A',
      script_formato: 'texto',
      type: 'addressGroup',
    });
  });

  it('cancelar remove do autocomplete só o objeto daquela tarefa; voltar de cancelado não recria', async () => {
    const r = await criarGrupo();
    await criarGrupo('GRP_OUTRO');
    const nomes = async () =>
      (await chamar(objetos, { body: { type: 'list', localidade: 'MATRIZ' }, token: token.filhaA })).body.map(
        (o) => o.nome
      );
    expect(await nomes()).toEqual(['SRV_A', 'GRP_NOVO', 'GRP_OUTRO']);

    const status = (s) =>
      chamar(tasks, { body: { type: 'updateStatus', taskId: r.body.taskId, status: s }, token: token.paiA });
    await chamar(tasks, {
      body: { type: 'setResponsavel', taskId: r.body.taskId, responsavelId: PAI_A },
      token: token.paiA,
    });
    expect((await status('cancelado')).status).toBe(200);
    expect(await nomes()).toEqual(['SRV_A', 'GRP_OUTRO']);

    expect((await status('aberto')).status).toBe(200);
    expect(await nomes()).toEqual(['SRV_A', 'GRP_OUTRO']);
  });

  it('concluir não remove o objeto', async () => {
    const r = await criarGrupo();
    await chamar(tasks, {
      body: { type: 'setResponsavel', taskId: r.body.taskId, responsavelId: PAI_A },
      token: token.paiA,
    });
    const ok = await chamar(tasks, {
      body: { type: 'updateStatus', taskId: r.body.taskId, status: 'concluido' },
      token: token.paiA,
    });
    expect(ok.status).toBe(200);
    expect(
      db()
        .linhas('objetos')
        .map((o) => claro('objetos', o).nome)
    ).toContain('GRP_NOVO');
  });
});

describe('localidades: renomear, excluir e importar numa transação (B7, B12)', () => {
  beforeEach(() => {
    db().tabelas.tasks.push({
      id: 3,
      created_at: '2026-01-03',
      nome: 'T-A2',
      status: 'aberto',
      localidade: 'MATRIZ',
      empresa_origem_uuid: FILHA_A,
      empresa_destino_uuid: PAI_A,
    });
  });

  it('renomear leva interfaces, objetos e tarefas junto, e não toca na Pai B', async () => {
    const r = await chamar(localidades, {
      body: { type: 'rename', oldName: 'MATRIZ', newName: 'SEDE' },
      token: token.paiA,
    });
    expect(r).toMatchObject({ status: 200, body: { interfaces: 1, objetos: 1, tarefas: 2 } });
    const de = (tabela, empresa, coluna = 'empresa') =>
      db()
        .linhas(tabela)
        .filter((x) => x[coluna] === empresa)
        .map((x) => x.localidade);
    expect(de('interfaces', PAI_A)).toEqual(['SEDE']);
    expect(de('objetos', PAI_A)).toEqual(['SEDE']);
    expect(de('tasks', PAI_A, 'empresa_destino_uuid')).toEqual(['SEDE', 'SEDE']);
    expect(de('interfaces', PAI_B)).toEqual(['MATRIZ']);
    expect(de('objetos', PAI_B)).toEqual(['MATRIZ']);

    const ifs = await chamar(interfaces, { body: { type: 'list', localidade: 'SEDE' }, token: token.filhaA });
    expect(ifs.body.map((i) => i.nome)).toEqual(['port1']);
  });

  it('renomear: 409 se o nome novo existe, 404 se o antigo não existe', async () => {
    await chamar(localidades, { body: { type: 'create', nome: 'FILIAL', filha: FILHA_A }, token: token.paiA });
    const dup = await chamar(localidades, {
      body: { type: 'rename', oldName: 'MATRIZ', newName: 'FILIAL' },
      token: token.paiA,
    });
    expect(dup).toMatchObject({ status: 409, body: { code: 'duplicado' } });
    const nada = await chamar(localidades, {
      body: { type: 'rename', oldName: 'NAO_EXISTE', newName: 'X' },
      token: token.paiA,
    });
    expect(nada).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
  });

  it('excluir apaga interfaces, objetos e a localidade; as tarefas ficam', async () => {
    const r = await chamar(localidades, { body: { type: 'delete', nome: 'MATRIZ' }, token: token.paiA });
    expect(r).toMatchObject({ status: 200, body: { localidades: 1, interfaces: 1, objetos: 1 } });
    expect(
      db()
        .linhas('objetos')
        .map((o) => o.empresa)
    ).toEqual([PAI_B]);
    expect(
      db()
        .linhas('tasks')
        .filter((t) => t.empresa_destino_uuid === PAI_A)
    ).toHaveLength(2);
  });

  it('criar duplicada: o UNIQUE do banco vira 409', async () => {
    const r = await chamar(localidades, {
      body: { type: 'create', nome: 'MATRIZ', filha: FILHA_A },
      token: token.paiA,
    });
    expect(r).toMatchObject({ status: 409, body: { code: 'duplicado' } });
  });

  it('import chama importar_config_vpn uma vez e mantém só os objetos de tarefas abertas', async () => {
    const aberta = await chamar(tasks, {
      body: {
        type: 'createObjeto',
        formType: 'fqdn',
        nomeObj: 'DE_TAREFA_ABERTA',
        fqdn: 'a.com',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });
    const cancelada = await chamar(tasks, {
      body: {
        type: 'createObjeto',
        formType: 'fqdn',
        nomeObj: 'DE_TAREFA_CONCLUIDA',
        fqdn: 'b.com',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });
    expect(aberta.status).toBe(200);
    db()
      .linhas('tasks')
      .find((t) => t.id === cancelada.body.taskId).status = 'concluido';

    db().log.length = 0;
    const conteudo = [
      'config firewall addrgrp',
      '    edit "GRP"',
      '        set member "backend-srv"',
      '    next',
      'end',
    ].join('\n');
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'MATRIZ', conteudo },
      token: token.paiA,
    });
    expect(r).toMatchObject({
      status: 200,
      body: { contagem: { gruposEndereco: 1 }, objetosDeTarefaMantidos: 1 },
    });
    expect(db().log.filter((l) => l.rpc === 'importar_config_vpn')).toHaveLength(1);
    expect(db().log.filter((l) => ['importar_config', 'importar_config_cifrado'].includes(l.rpc))).toEqual([]);
    // Fora a função: só a leitura dos objetos legados da localidade e a cifragem do único legado (SRV_A, id 30).
    expect(
      db()
        .log.filter((l) => l.tabela && l.tabela !== 'cripto_chaves')
        .map((l) => [l.tabela, l.op, ...l.filtros.filter((f) => f[0] === 'id').map((f) => f[1])])
    ).toEqual([
      ['objetos', 'select'],
      ['objetos', 'update', 30],
    ]);
    expect(
      db()
        .linhas('objetos')
        .filter((o) => o.empresa === PAI_A)
        .map((o) => claro('objetos', o).nome)
        .sort()
    ).toEqual(['DE_TAREFA_ABERTA', 'GRP']);
    expect(textoPuroNoBanco(db(), { ignorar: { tasks: [1, 2, 3], objetos: [31], empresas: [1, 2, 3, 4, 5] } })).toEqual(
      []
    );
  });

  it('falha do banco no import = 500 sem detalhe', async () => {
    db().falharImport = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'MATRIZ', conteudo: 'config system zone\n edit "Z"\n next\nend' },
      token: token.paiA,
    });
    log.mockRestore();
    expect(r).toMatchObject({ status: 500, body: { message: 'Erro interno', code: 'interno' } });
  });
});

describe('idiomas (X-Idioma, idioma da empresa e e-mails)', () => {
  const en = { 'x-idioma': 'en' };
  const linhaEmpresa = (uuid) =>
    db()
      .linhas('empresas')
      .find((e) => e.uuid === uuid);
  // 012: idioma e avisos são preferências do usuário (o proprietário tem id = uuid da empresa).
  const linhaUsuario = (id) =>
    db()
      .linhas('usuarios')
      .find((u) => u.id === id);

  it('erro de validação em inglês com X-Idioma: en; o code não muda', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, porta: '' },
      token: token.filhaA,
      headers: en,
    });
    expect(r).toMatchObject({ status: 400, body: { message: 'Enter the service.', code: 'validacao' } });
    const longo = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, nomeRegra: 'x'.repeat(36) },
      token: token.filhaA,
      headers: en,
    });
    expect(longo.body.message).toBe('The rule name must be at most 35 characters.');
  });

  it('403, 401 e 404 em inglês', async () => {
    const papel = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.paiA, headers: en });
    expect(papel).toMatchObject({
      status: 403,
      body: { message: "You don't have permission to do this.", code: 'papel' },
    });
    const semToken = await chamar(tasks, { body: { type: 'list' }, headers: en });
    expect(semToken.body).toEqual({ message: 'Log in to continue.', code: 'sem_token' });
    const nada = await chamar(tasks, { body: { type: 'get', taskId: 999 }, token: token.paiA, headers: en });
    expect(nada.body).toEqual({ message: 'Task not found', code: 'nao_encontrada' });
  });

  it('header inválido ou ausente cai em pt-BR', async () => {
    for (const headers of [{ 'x-idioma': 'fr' }, { 'x-idioma': 'EN' }, { 'x-idioma': '' }, {}]) {
      const r = await chamar(tasks, {
        body: { type: 'createRegra', ...regra, porta: '' },
        token: token.filhaA,
        headers,
      });
      expect(r.body.message).toBe('Informe a porta.');
    }
  });

  it('login e me devolvem o idioma salvo (null = automático)', async () => {
    const login = await chamar(account, { body: { type: 'login', username: 'a@pai', password: SENHA } });
    expect(login.body.idioma).toBeNull();
    linhaUsuario(PAI_A).idioma = 'en';
    const me = await chamar(account, { body: { type: 'me' }, token: token.paiA });
    expect(me.body.idioma).toBe('en');
    const login2 = await chamar(account, { body: { type: 'login', username: 'a@pai', password: SENHA } });
    expect(login2.body.idioma).toBe('en');
  });

  it('updatePreferencias grava só no usuário da sessão (uuid no body é ignorado)', async () => {
    const r = await chamar(account, {
      body: { type: 'updatePreferencias', idioma: 'en', uuid: PAI_A, empresa: PAI_A, id: PAI_A },
      token: token.filhaA,
    });
    expect(r).toMatchObject({ status: 200, body: { idioma: 'en', message: 'Preferences saved.' } });
    expect(linhaUsuario(FILHA_A).idioma).toBe('en');
    expect(linhaUsuario(PAI_A).idioma).toBeNull();
    expect(linhaUsuario(FILHA_B).idioma).toBeNull();
    // A empresa não muda (preferência pessoal).
    expect(linhaEmpresa(FILHA_A).idioma).toBeUndefined();

    const auto = await chamar(account, { body: { type: 'updatePreferencias', idioma: null }, token: token.filhaA });
    expect(auto).toMatchObject({ status: 200, body: { idioma: null, message: 'Preferências salvas.' } });
    expect(linhaUsuario(FILHA_A).idioma).toBeNull();
  });

  it('updatePreferencias recusa idioma fora da lista ou ausente (400) e exige login', async () => {
    for (const body of [{ idioma: 'fr' }, { idioma: 'EN' }, { idioma: 1 }, {}]) {
      const r = await chamar(account, { body: { type: 'updatePreferencias', ...body }, token: token.paiA });
      expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    }
    expect(linhaUsuario(PAI_A).idioma).toBeNull();
    const anonimo = await chamar(account, { body: { type: 'updatePreferencias', idioma: 'en' } });
    expect(anonimo.status).toBe(401);
  });

  it('e-mail de nova tarefa sai no idioma do usuário da Pai, não no da Filha que enviou', async () => {
    linhaUsuario(PAI_A).idioma = 'en';
    linhaUsuario(FILHA_A).idioma = 'pt-BR';
    const r = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, obs: 'olá <b>' },
      token: token.filhaA,
      headers: { 'x-idioma': 'pt-BR' },
    });
    // A resposta segue o idioma da tela da Filha.
    expect(r.body.message).toBe('Regra de firewall enviada.');
    expect(emails[0].subject).toBe('#1 [ISENDIT] New firewall rule request');
    expect(emails[0].html).toContain('Script to create the rule:');
    expect(emails[0].html).toContain('<strong>Site:</strong>');
    expect(emails[0].html).not.toContain('Localidade');
    expect(emails[0].html).toContain('olá &lt;b&gt;');
    // O script vai igual, em qualquer idioma.
    expect(emails[0].html).toContain('config firewall policy');

    emails.length = 0;
    linhaUsuario(PAI_A).idioma = null;
    // Outro nome: o primeiro chamado (R1) ainda está aberto (T0 fase 2: nome repetido = 409).
    await chamar(tasks, { body: { type: 'createRegra', ...regra, nomeRegra: 'R2' }, token: token.filhaA, headers: en });
    expect(emails[0].subject).toBe('#2 [ISENDIT] Nova solicitação de regra de Firewall criada');
  });

  it('e-mail de objeto no idioma do usuário da Pai', async () => {
    linhaUsuario(PAI_A).idioma = 'en';
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'SITE_X', fqdn: 'x.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(r.status).toBe(200);
    expect(emails[0].subject).toBe('#1 [ISENDIT] New FQDN request');
    expect(emails[0].html).toContain('Object name');
  });

  it('e-mail de recuperação: idioma salvo do usuário; sem idioma salvo, o da requisição', async () => {
    await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' }, headers: en });
    expect(emails[0].subject).toBe('Password recovery');
    expect(emails[0].text).toContain('valid for 30 minutes');

    emails.length = 0;
    linhaUsuario(PAI_A).idioma = 'pt-BR';
    await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' }, headers: en });
    expect(emails[0].subject).toBe('Recuperação de Senha');
  });

  it('esqueci a senha: mesma mensagem para e-mail existente ou não, em cada idioma', async () => {
    const existe = await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' }, headers: en });
    const naoExiste = await chamar(account, { body: { type: 'forgotPassword', email: 'x@nada' }, headers: en });
    expect(existe.body).toEqual(naoExiste.body);
    expect(existe.body.message).toBe('If this email is registered, the recovery instructions have been sent.');
  });
});

/* ------------------------------------------------------------------ */
/* Uma Filha por localidade (migration 008)                            */
/* ------------------------------------------------------------------ */

describe('localidades: uma Filha por localidade (008)', () => {
  // Pai A com duas Filhas (A e A2); a Pai B (com a Filha B) é a "outra Pai".
  const FILHA_A2 = 'aaaaaaaa-2222-4000-8000-0000000000a2';
  const filhaA2 = {
    id: 6,
    uuid: FILHA_A2,
    nome: 'Cliente A2',
    email: 'a2@filha',
    destinataria: false,
    empresaPai_uuid: PAI_A,
  };
  const tokenA2 = tokenDe(filhaA2);

  beforeEach(() => {
    const t = db().tabelas;
    t.empresas.push({ ...filhaA2, senha: HASH });
    t.usuarios.push(...proprietariosDe([{ ...filhaA2, senha: HASH }]));
    t.localidades.push(
      { id: 13, nome: 'FILIAL-A2', empresa: PAI_A, filha_uuid: FILHA_A2 },
      { id: 14, nome: 'SEM-FILHA', empresa: PAI_A, filha_uuid: null }
    );
    t.interfaces.push({ id: 22, nome: 'port7', localidade: 'FILIAL-A2', empresa: PAI_A });
    t.objetos.push({ id: 32, nome: 'SRV_A2', info: 'set fqdn "a2"', localidade: 'FILIAL-A2', empresa: PAI_A });
  });

  const listar = async (tk) => (await chamar(localidades, { body: { type: 'list' }, token: tk })).body;
  const loc = (nome, empresa = PAI_A) =>
    db()
      .linhas('localidades')
      .find((l) => l.nome === nome && l.empresa === empresa);
  const atualizar = (body, tk = token.paiA, headers) =>
    chamar(localidades, { body: { type: 'update', ...body }, token: tk, headers });

  describe('localidades.list', () => {
    it('cada Filha vê só as dela; sem Filha não aparece para ninguém', async () => {
      expect(await listar(token.filhaA)).toEqual([{ nome: 'MATRIZ' }]);
      expect(await listar(tokenA2)).toEqual([{ nome: 'FILIAL-A2' }]);
      expect(await listar(token.filhaB)).toEqual([{ nome: 'MATRIZ' }]);
    });

    it('a Pai vê todas, por nome, com a Filha (ou null), sem ids', async () => {
      expect(await listar(token.paiA)).toEqual([
        { nome: 'FILIAL-A2', filha: { uuid: FILHA_A2, nome: 'Cliente A2' } },
        { nome: 'MATRIZ', filha: { uuid: FILHA_A, nome: 'Cliente A' } },
        { nome: 'SEM-FILHA', filha: null },
      ]);
    });

    it('nomes das Filhas numa consulta só (sem N+1)', async () => {
      db().log.length = 0;
      await listar(token.paiA);
      expect(db().log.filter((l) => l.tabela === 'empresas')).toHaveLength(1);
    });
  });

  describe('acesso da Filha', () => {
    const ifs = (tk, localidade) => chamar(interfaces, { body: { type: 'list', localidade }, token: tk });
    const objs = (tk, localidade) => chamar(objetos, { body: { type: 'list', localidade }, token: tk });

    it('interfaces.list e objetos.list de localidade de outra Filha, sem Filha ou inexistente = 404', async () => {
      for (const nome of ['FILIAL-A2', 'SEM-FILHA', 'NAO-EXISTE']) {
        expect(await ifs(token.filhaA, nome)).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
        expect(await objs(token.filhaA, nome)).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
      }
      expect((await ifs(tokenA2, 'FILIAL-A2')).body.map((i) => i.nome)).toEqual(['port7']);
      expect((await objs(tokenA2, 'FILIAL-A2')).body.map((o) => o.nome)).toEqual(['SRV_A2']);
    });

    it('createRegra e createObjeto na localidade de outra Filha = 404, nada gravado, sem e-mail', async () => {
      const [tAntes, oAntes] = [db().linhas('tasks').length, db().linhas('objetos').length];
      const { enviarEmail } = await import('../mailer.js');
      enviarEmail.mockClear();
      const r1 = await chamar(tasks, {
        body: { type: 'createRegra', ...regra, localidade: 'FILIAL-A2' },
        token: token.filhaA,
      });
      const r2 = await chamar(tasks, {
        body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'NOVO', fqdn: 'x.com', localidade: 'FILIAL-A2' },
        token: token.filhaA,
      });
      for (const r of [r1, r2]) expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
      expect(db().linhas('tasks')).toHaveLength(tAntes);
      expect(db().linhas('objetos')).toHaveLength(oAntes);
      expect(enviarEmail).not.toHaveBeenCalled();
    });

    it('objeto que já existe na localidade de outra Filha = 404, não 409; na própria, 409', async () => {
      const body = {
        type: 'createObjeto',
        formType: 'fqdn',
        nomeObj: 'SRV_A2',
        fqdn: 'x.com',
        localidade: 'FILIAL-A2',
      };
      expect(await chamar(tasks, { body, token: token.filhaA })).toMatchObject({ status: 404 });
      expect(await chamar(tasks, { body, token: tokenA2 })).toMatchObject({
        status: 409,
        body: { code: 'nome_duplicado' },
      });
    });
  });

  describe('create', () => {
    const criar = (body, tk = token.paiA) => chamar(localidades, { body: { type: 'create', ...body }, token: tk });

    it('com a Filha: a localidade nasce dela', async () => {
      const r = await criar({ nome: 'NOVA', filha: FILHA_A2 });
      expect(r).toMatchObject({ status: 200, body: { success: true, message: 'Localidade criada com sucesso' } });
      expect(loc('NOVA').filha_uuid).toBe(FILHA_A2);
      expect(await listar(tokenA2)).toContainEqual({ nome: 'NOVA' });
      expect(await listar(token.filhaA)).not.toContainEqual({ nome: 'NOVA' });
    });

    it('sem filha ou com formato inválido = 400 com mensagem', async () => {
      for (const filha of [undefined, null, '', 'nao-e-uuid']) {
        const r = await criar({ nome: 'NOVA', filha });
        expect(r).toMatchObject({
          status: 400,
          body: { code: 'validacao', message: 'Escolha o cliente da localidade.' },
        });
      }
      const en = await chamar(localidades, {
        body: { type: 'create', nome: 'NOVA' },
        token: token.paiA,
        headers: { 'x-idioma': 'en' },
      });
      expect(en.body.message).toBe("Choose the site's client.");
      expect(loc('NOVA')).toBeUndefined();
    });

    it('Filha de outra Pai, uuid de uma Pai ou inexistente = 400 filha_invalida e nada criado', async () => {
      for (const filha of [FILHA_B, PAI_A, 'dddddddd-0000-4000-8000-000000000000']) {
        const r = await criar({ nome: 'NOVA', filha });
        expect(r).toMatchObject({
          status: 400,
          body: { code: 'filha_invalida', message: 'O cliente escolhido não é um cliente da sua empresa.' },
        });
      }
      expect(loc('NOVA')).toBeUndefined();
    });

    it('Filha chamando = 403', async () => {
      expect((await criar({ nome: 'NOVA', filha: FILHA_A }, token.filhaA)).status).toBe(403);
    });
  });

  describe('update', () => {
    it('só a Filha: a anterior perde o acesso na hora, a nova ganha; as tarefas antigas ficam', async () => {
      expect((await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA })).status).toBe(200);
      const r = await atualizar({ nome: 'MATRIZ', novoNome: 'MATRIZ', filha: FILHA_A2 });
      expect(r).toMatchObject({
        status: 200,
        body: { message: 'Localidade atualizada com sucesso', nome: 'MATRIZ', filha: FILHA_A2, filhaAnterior: FILHA_A },
      });
      const deA = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
      expect(deA).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
      const deA2 = { type: 'createRegra', ...regra, nomeRegra: 'R2' };
      expect((await chamar(tasks, { body: deA2, token: tokenA2 })).status).toBe(200);
      const lista = await chamar(tasks, { body: { type: 'list' }, token: token.filhaA });
      expect(lista.body.tasks.filter((t) => t.localidade === 'MATRIZ').length).toBeGreaterThanOrEqual(2);
      expect(await listar(token.filhaA)).toEqual([]);
    });

    it('só o nome: interfaces, objetos e tarefas acompanham; a Filha continua', async () => {
      const r = await atualizar({ nome: 'MATRIZ', novoNome: 'SEDE', filha: FILHA_A });
      expect(r).toMatchObject({ status: 200, body: { nome: 'SEDE', interfaces: 1, objetos: 1, tarefas: 1 } });
      expect(loc('SEDE').filha_uuid).toBe(FILHA_A);
      const ifs = await chamar(interfaces, { body: { type: 'list', localidade: 'SEDE' }, token: token.filhaA });
      expect(ifs.body.map((i) => i.nome)).toEqual(['port1']);
      expect(
        db()
          .linhas('tasks')
          .find((t) => t.id === 1).localidade
      ).toBe('SEDE');
    });

    it('nome e Filha juntos', async () => {
      const r = await atualizar({ nome: 'SEM-FILHA', novoNome: 'LAB', filha: FILHA_A });
      expect(r).toMatchObject({ status: 200, body: { nome: 'LAB', filha: FILHA_A, filhaAnterior: null } });
      expect(await listar(token.filhaA)).toEqual([{ nome: 'LAB' }, { nome: 'MATRIZ' }]);
    });

    it('nome duplicado = 409 e nada muda (nem a Filha)', async () => {
      const r = await atualizar({ nome: 'MATRIZ', novoNome: 'FILIAL-A2', filha: FILHA_A2 });
      expect(r).toMatchObject({ status: 409, body: { code: 'duplicado' } });
      expect(loc('MATRIZ').filha_uuid).toBe(FILHA_A);
    });

    it('Filha inválida = 400 e nada muda (nem o nome)', async () => {
      const r = await atualizar({ nome: 'MATRIZ', novoNome: 'SEDE', filha: FILHA_B });
      expect(r).toMatchObject({ status: 400, body: { code: 'filha_invalida' } });
      expect(loc('MATRIZ')).toMatchObject({ filha_uuid: FILHA_A });
      expect(loc('SEDE')).toBeUndefined();
      expect((await atualizar({ nome: 'MATRIZ', novoNome: 'SEDE' })).status).toBe(400);
    });

    it('localidade de outra Pai = 404; Filha chamando = 403', async () => {
      expect(await atualizar({ nome: 'SO-B', novoNome: 'X', filha: FILHA_A })).toMatchObject({ status: 404 });
      expect(loc('SO-B', PAI_B).nome).toBe('SO-B');
      expect((await atualizar({ nome: 'MATRIZ', novoNome: 'X', filha: FILHA_A }, token.filhaA)).status).toBe(403);
    });
  });

  describe('delete, import e Filha apagada', () => {
    it('delete apaga a localidade (a Filha deixa de vê-la); import não mexe na Filha', async () => {
      const r = await chamar(localidades, {
        body: { type: 'import', localidade: 'FILIAL-A2', conteudo: 'config system zone\n edit "Z"\n next\nend' },
        token: token.paiA,
      });
      expect(r.status).toBe(200);
      expect(loc('FILIAL-A2').filha_uuid).toBe(FILHA_A2);
      await chamar(localidades, { body: { type: 'delete', nome: 'FILIAL-A2' }, token: token.paiA });
      expect(await listar(tokenA2)).toEqual([]);
    });

    it('apagar a Filha deixa a localidade sem Filha (on delete set null), sem perder o inventário', async () => {
      await db().from('empresas').delete().eq('uuid', FILHA_A2);
      expect(loc('FILIAL-A2').filha_uuid).toBeNull();
      expect(
        db()
          .linhas('interfaces')
          .some((i) => i.localidade === 'FILIAL-A2')
      ).toBe(true);
    });
  });

  describe('account.me', () => {
    it('Pai recebe uuid e a contagem de localidades por Filha', async () => {
      const r = await chamar(account, { body: { type: 'me' }, token: token.paiA });
      expect(r.body.filhas).toEqual([
        { uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', status: 'ativo', localidades: 1, usuarios: 1 },
        { uuid: FILHA_A2, nome: 'Cliente A2', email: 'a2@filha', status: 'ativo', localidades: 1, usuarios: 1 },
      ]);
      expect(r.body).not.toHaveProperty('localidades');
    });

    it('Filha recebe as próprias localidades', async () => {
      expect((await chamar(account, { body: { type: 'me' }, token: tokenA2 })).body.localidades).toEqual(['FILIAL-A2']);
    });
  });
});

/* ------------------------------------------------------------------ */
/* Campos cifrados (migration 010, docs/cripto.md)                     */
/* ------------------------------------------------------------------ */

describe('campos cifrados (010)', () => {
  // Linhas semeadas em texto puro (legado): ficam fora da varredura.
  const LEGADO = { tasks: [1, 2], objetos: [30, 31], empresas: [1, 2, 3, 4, 5] };
  const get = (taskId, tk = token.paiA) => chamar(tasks, { body: { type: 'get', taskId }, token: tk });
  const listarObjetos = async (tk = token.filhaA, localidade = 'MATRIZ') =>
    (await chamar(objetos, { body: { type: 'list', localidade }, token: tk })).body;

  /** Troca as empresas semeadas por versões com e-mail cifrado + hash (como depois do backfill). */
  const cifrarEmpresas = () => {
    db().tabelas.empresas = db().tabelas.empresas.map((e) => cifrarLinha('empresas', e));
  };

  const objetoIp = {
    type: 'createObjeto',
    formType: 'ip',
    nomeObj: 'NOVO_IP',
    ip: '10.77.0.0',
    masc: '/24',
    desc: 'COMENTARIO-SECRETO',
    obs: 'OBS-SECRETA\nsegunda linha',
    localidade: 'MATRIZ',
  };
  const regraSecreta = {
    ...regra,
    porta: 'PORTA-SECRETA',
    objetoorigem: 'ORIGEM-SECRETA',
    objetodestino: 'DESTINO-SECRETO',
    objetouser: 'USER-SECRETO',
    objetogrupo: 'GRUPO-SECRETO',
    desc: 'DESC-SECRETA',
    obs: 'OBS-REGRA-SECRETA',
  };
  // T0 fase 2: os nomes "secretos" da regra existem no inventário (cifrados, como o import grava).
  const inventarioSecreto = () =>
    db().tabelas.objetos.push(
      ...[
        ['ORIGEM-SECRETA', 'endereco'],
        ['DESTINO-SECRETO', 'endereco'],
        ['PORTA-SECRETA', 'servico'],
        ['USER-SECRETO', 'usuario'],
        ['GRUPO-SECRETO', 'grupo_usuario'],
      ].map(([nome, categoria], i) =>
        cifrarLinha('objetos', { id: 8000 + i, nome, info: null, categoria, localidade: 'MATRIZ', empresa: PAI_A })
      )
    );

  it('varredura: regra, objetos e import não deixam texto puro nas colunas cifradas', async () => {
    inventarioSecreto();
    expect((await chamar(tasks, { body: { type: 'createRegra', ...regraSecreta }, token: token.filhaA })).status).toBe(
      200
    );
    expect((await chamar(tasks, { body: objetoIp, token: token.filhaA })).status).toBe(200);
    const fqdn = {
      type: 'createObjeto',
      formType: 'fqdn',
      nomeObj: 'SITE',
      fqdn: 'fqdn-secreto.example',
      localidade: 'MATRIZ',
    };
    expect((await chamar(tasks, { body: fqdn, token: token.filhaA })).status).toBe(200);
    const grupo = {
      type: 'createObjeto',
      formType: 'addressGroup',
      nomeObj: 'GRP',
      membros: 'SRV_A',
      localidade: 'MATRIZ',
    };
    expect((await chamar(tasks, { body: grupo, token: token.filhaA })).status).toBe(200);
    const conteudo = [
      'config firewall address',
      '    edit "IMPORT-SECRETO"',
      '        set subnet 10.88.0.1 255.255.255.255',
      '    next',
      'end',
    ].join('\n');
    expect(
      (await chamar(localidades, { body: { type: 'import', localidade: 'MATRIZ', conteudo }, token: token.paiA }))
        .status
    ).toBe(200);

    expect(textoPuroNoBanco(db(), { ignorar: { ...LEGADO, objetos: [31] } })).toEqual([]);
    const tabelas = JSON.stringify([db().linhas('tasks').slice(2), db().linhas('objetos')]);
    for (const segredo of [
      'PORTA-SECRETA',
      'ORIGEM-SECRETA',
      'DESTINO-SECRETO',
      'USER-SECRETO',
      'GRUPO-SECRETO',
      'DESC-SECRETA',
      'OBS-REGRA-SECRETA',
      '10.77.0.0',
      'COMENTARIO-SECRETO',
      'OBS-SECRETA',
      'fqdn-secreto',
      'IMPORT-SECRETO',
      '10.88.0.1',
      'a@filha',
      'set srcintf',
    ]) {
      expect(tabelas).not.toContain(segredo);
    }
    // Ficam legíveis de propósito: nome da tarefa, localidade, tipo, status.
    expect(db().linhas('tasks').at(-1)).toMatchObject({
      nome: 'GRP',
      localidade: 'MATRIZ',
      type: 'addressGroup',
      status: 'aberto',
    });
  });

  it('tasks.get devolve exatamente o que foi enviado, mascara numérica e o script igual ao gerado', async () => {
    const r = await chamar(tasks, { body: objetoIp, token: token.filhaA });
    const pai = await get(r.body.taskId);
    expect(pai.status).toBe(200);
    expect(pai.body.task).toMatchObject({
      nome: 'NOVO_IP',
      ip: '10.77.0.0',
      mascara: 24,
      fqdn: '',
      membros: '',
      descricao: 'COMENTARIO-SECRETO',
      observacao: 'OBS-SECRETA\nsegunda linha',
      script_formato: 'texto',
    });
    const { type: _t, ...dto } = objetoIp;
    // Auditoria (020): o marcador leva o número do chamado (o gravado e devolvido).
    expect(pai.body.task.numero).toBe(r.body.numero);
    expect(pai.body.task.script).toBe(buildObjetoScript({ ...dto, numeroChamado: r.body.numero }));
    expect(pai.body.task).not.toHaveProperty('mascara_cifrada');
    expect(pai.body.task).not.toHaveProperty('autor');

    const filha = await get(r.body.taskId, token.filhaA);
    expect(filha.body.task).toMatchObject({ ip: '10.77.0.0', mascara: 24 });
    // O proprietário do cliente é Admin: desde a 014 recebe o mesmo script.
    expect(filha.body.task.script).toBe(pai.body.task.script);

    inventarioSecreto();
    const rr = await chamar(tasks, { body: { type: 'createRegra', ...regraSecreta }, token: token.filhaA });
    const regraLida = (await get(rr.body.taskId)).body.task;
    expect(regraLida).toMatchObject({
      porta: 'PORTA-SECRETA',
      interface_origem: 'port1',
      interface_destino: 'any',
      objeto_origem: 'ORIGEM-SECRETA',
      objeto_destino: 'DESTINO-SECRETO',
      user: 'USER-SECRETO',
      grupo: 'GRUPO-SECRETO',
      descricao: 'DESC-SECRETA',
      observacao: 'OBS-REGRA-SECRETA',
      nat: 1,
      acao: 1,
    });
    expect(regraLida.script).toBe(
      buildPolicyScript({
        ...regraSecreta,
        interfaceOrigem: 'port1',
        interfaceDestino: 'any',
        numeroChamado: rr.body.numero,
      })
    );
  });

  it('legado em texto puro (tarefa, máscara smallint, objeto, empresa) continua legível', async () => {
    db().tabelas.tasks.push({
      id: 50,
      created_at: '2026-01-05',
      nome: 'LEGADO',
      type: 'ip',
      status: 'aberto',
      ip: '192.168.0.0',
      mascara: 16,
      script: 'config firewall address',
      script_formato: 'html',
      localidade: 'MATRIZ',
      empresa_origem_uuid: FILHA_A,
      empresa_destino_uuid: PAI_A,
    });
    expect((await get(50)).body.task).toMatchObject({
      ip: '192.168.0.0',
      mascara: 16,
      script: 'config firewall address',
    });
    expect((await get(1)).body.task.script).toBe('SCRIPT-A');
    expect(await listarObjetos()).toEqual([
      { nome: 'SRV_A', info: 'set subnet 10.0.0.1 255.255.255.255', categoria: 'endereco' },
    ]);
    const me = await chamar(account, { body: { type: 'me' }, token: token.filhaA });
    expect(me.body).toMatchObject({ email: 'a@filha', pai: { email: 'a@pai' } });
    const login = await chamar(account, { body: { type: 'login', username: 'a@filha', password: SENHA } });
    expect(login.body.success).toBe(true);
  });

  it('e-mail cifrado: login sem diferenciar maiúsculas/espaços, me, autor e aviso para a Pai decifrados', async () => {
    cifrarEmpresas();
    expect(textoPuroNoBanco(db(), { ignorar: { tasks: LEGADO.tasks, objetos: LEGADO.objetos } })).toEqual([]);

    for (const username of ['a@pai', 'A@PAI', '  a@Pai ']) {
      const r = await chamar(account, { body: { type: 'login', username, password: SENHA } });
      expect(r).toMatchObject({ status: 200, body: { success: true, uuid: PAI_A } });
    }
    const errada = await chamar(account, { body: { type: 'login', username: 'A@PAI', password: 'errada' } });
    const inexistente = await chamar(account, { body: { type: 'login', username: 'nao@existe', password: SENHA } });
    expect(errada).toMatchObject({ status: 401, body: { code: 'login_invalido' } });
    expect(inexistente).toEqual({ ...errada, headers: inexistente.headers });

    const me = await chamar(account, { body: { type: 'me' }, token: token.paiA });
    expect(me.body).toMatchObject({ email: 'a@pai', filhas: [{ uuid: FILHA_A, email: 'a@filha' }] });

    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r.status).toBe(200);
    expect(claro('tasks', db().linhas('tasks').at(-1)).autor).toBe('a@filha');
    expect(emails.at(-1).to).toBe('a@pai');
  });

  it('conta pendente com e-mail cifrado: o mesmo 401 do login errado', async () => {
    cifrarEmpresas();
    db()
      .linhas('usuarios')
      .find((u) => u.id === FILHA_A).convite_pendente = true;
    const r = await chamar(account, { body: { type: 'login', username: 'A@filha', password: SENHA } });
    expect(r).toMatchObject({ status: 401, body: { code: 'login_invalido' } });
  });

  it('esqueci a senha com e-mail cifrado: o reset vai para o e-mail decifrado', async () => {
    cifrarEmpresas();
    const r = await chamar(account, { body: { type: 'forgotPassword', email: ' A@Pai ' } });
    expect(r.status).toBe(200);
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('a@pai');
  });

  it('objeto duplicado = 409 com nome cifrado e com nome legado; 404 de acesso vem antes', async () => {
    const criar = (nomeObj, tk = token.filhaA, localidade = 'MATRIZ') =>
      chamar(tasks, {
        body: { type: 'createObjeto', formType: 'fqdn', nomeObj, fqdn: 'a.com', localidade },
        token: tk,
      });
    expect((await criar('CIFRADO')).status).toBe(200);
    const antes = db().linhas('tasks').length;
    expect(await criar('CIFRADO')).toMatchObject({ status: 409, body: { code: 'nome_duplicado' } });
    expect(await criar('SRV_A')).toMatchObject({ status: 409, body: { code: 'nome_duplicado' } });
    // T0 fase 3 (7b): o FortiOS recusa a duplicata sem diferenciar maiúsculas.
    expect(await criar('cifrado')).toMatchObject({ status: 409, body: { code: 'nome_duplicado' } });
    // Localidade de outra Filha (sem acesso): 404, nunca 409.
    expect(await criar('SRV_B', token.filhaA, 'SO-B')).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    expect(db().linhas('tasks')).toHaveLength(antes);
  });

  it('import: mantém objeto de tarefa aberta (cifrado e legado) e o do config vence o de mesmo nome', async () => {
    const aberta = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'VAI_VENCER', fqdn: 'a.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    const fica = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'FICA_CIFRADO', fqdn: 'b.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect([aberta.status, fica.status]).toEqual([200, 200]);
    // Objeto de tarefa aberta gravado pelo código antigo: texto puro, sem hash.
    db().tabelas.objetos.push({
      id: 60,
      nome: 'FICA_LEGADO',
      info: 'set fqdn "c.com"',
      localidade: 'MATRIZ',
      empresa: PAI_A,
      origem: 'tarefa',
      tarefa_id: fica.body.taskId,
    });
    const conteudo = [
      'config firewall address',
      '    edit "VAI_VENCER"',
      '        set subnet 10.1.1.1 255.255.255.255',
      '    next',
      'end',
    ].join('\n');
    const r = await chamar(localidades, {
      body: { type: 'import', localidade: 'MATRIZ', conteudo },
      token: token.paiA,
    });
    expect(r).toMatchObject({ status: 200, body: { contagem: { enderecos: 1 }, objetosDeTarefaMantidos: 2 } });

    const lista = await listarObjetos();
    expect(lista.map((o) => o.nome).sort()).toEqual(['FICA_CIFRADO', 'FICA_LEGADO', 'VAI_VENCER']);
    expect(lista.find((o) => o.nome === 'VAI_VENCER').info).toBe('set subnet 10.1.1.1 255.255.255.255');
    const vencedor = db()
      .linhas('objetos')
      .find((o) => o.empresa === PAI_A && claro('objetos', o).nome === 'VAI_VENCER');
    expect(vencedor).toMatchObject({ origem: 'import', tarefa_id: null });
    // O legado mantido ganhou cifra e hash; nada em texto puro.
    expect(
      textoPuroNoBanco(db(), { ignorar: { tasks: LEGADO.tasks, objetos: [31], empresas: LEGADO.empresas } })
    ).toEqual([]);
  });

  describe('impressão da chave diferente da registrada', () => {
    beforeEach(() => {
      esquecerConferencia();
      db()
        .linhas('cripto_chaves')
        .find((l) => l.kid === 'v1').impressao = 'f'.repeat(64);
    });
    afterEach(() => esquecerConferencia());

    it('escrita = 500 configuracao e nada gravado; leitura funciona', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      for (const pai of [PAI_A, PAI_B]) garantirInventarioDeRegra(db(), pai, 'MATRIZ');
      const antes = { tasks: db().linhas('tasks').length, objetos: db().linhas('objetos').length };
      const r1 = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
      const r2 = await chamar(tasks, { body: objetoIp, token: token.filhaA });
      const r3 = await chamar(localidades, {
        body: { type: 'import', localidade: 'MATRIZ', conteudo: 'config system zone\n edit "Z"\n next\nend' },
        token: token.paiA,
      });
      for (const r of [r1, r2, r3]) expect(r).toMatchObject({ status: 500, body: { code: 'configuracao' } });
      expect(log.mock.calls.flat().join('\n')).toContain('[cripto] chave ativa v1 não confere com o banco');
      log.mockRestore();
      expect(db().linhas('tasks')).toHaveLength(antes.tasks);
      expect(db().linhas('objetos')).toHaveLength(antes.objetos);
      expect(emails).toHaveLength(0);

      // SRV_A e o inventário de regra (all, HTTPS, SSH) semeado acima.
      expect(await listarObjetos()).toHaveLength(4);
    });

    it('impressão ausente também bloqueia a escrita', async () => {
      db().tabelas.cripto_chaves = db()
        .linhas('cripto_chaves')
        .filter((l) => l.kid !== 'indice');
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
      log.mockRestore();
      expect(r).toMatchObject({ status: 500, body: { code: 'configuracao' } });
    });
  });

  it('valor que não decifra numa leitura = 500 interno, sem detalhe', async () => {
    const r0 = await chamar(tasks, { body: objetoIp, token: token.filhaA });
    const linha = db()
      .linhas('tasks')
      .find((t) => t.id === r0.body.taskId);
    const partes = linha.script.split(':');
    partes[3] = Buffer.alloc(16).toString('base64url');
    linha.script = partes.join(':');

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await get(r0.body.taskId);
    const logs = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(r).toMatchObject({
      status: 500,
      body: { message: 'Erro interno', code: 'interno', requestId: expect.any(String) },
    });
    expect(JSON.stringify(r.body)).not.toContain('script');
    expect(logs).toContain(`[cripto] falha ao decifrar tasks.script id=${r0.body.taskId} kid=v1`);
    expect(logs).not.toContain('config firewall');
  });
});
