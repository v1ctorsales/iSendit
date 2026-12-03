/*
 * Testes dos 5 endpoints com um Supabase falso em memória (sem banco real, sem e-mail real).
 * Foco: isolamento entre empresas (o tenant vem do token, nunca do body), papéis e os bugs
 * corrigidos nesta fase (S2-S6, B3, B8, B9).
 */
import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails } = vi.hoisted(() => ({ banco: { atual: null }, emails: [] }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  // Devolve um `info` falso, como o do nodemailer.
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { messageId: '<falso@teste>', accepted: [msg.to], rejected: [], response: '250 2.0.0 OK falso' };
  }),
}));

import { assinarReset, assinarSessao } from '../auth.js';
import { chamar } from '../test/chamar.js';
import account from '../../api/account.js';
import tasks from '../../api/tasks.js';
import localidades from '../../api/localidades.js';
import interfaces from '../../api/interfaces.js';
import objetos from '../../api/objetos.js';

const db = () => banco.atual;
const hash = (s) => bcrypt.hashSync(s, 4);

const EMPRESAS = {
  paiA: { id: 1, uuid: 'pai-a', nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: 'pai-b', nome: 'MSP B', email: 'b@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: {
    id: 3,
    uuid: 'filha-a',
    nome: 'Cliente A',
    email: 'a@filha',
    destinataria: false,
    empresaPai_uuid: 'pai-a',
  },
  filhaB: {
    id: 4,
    uuid: 'filha-b',
    nome: 'Cliente B',
    email: 'b@filha',
    destinataria: false,
    empresaPai_uuid: 'pai-b',
  },
  orfa: { id: 5, uuid: 'orfa', nome: 'Órfã', email: 'o@filha', destinataria: false, empresaPai_uuid: null },
};
const SENHA = 'senha-forte';
const HASH = hash(SENHA);

const token = Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, assinarSessao(e)]));

function semear() {
  db().reset({
    empresas: Object.values(EMPRESAS).map((e) => ({ ...e, senha: HASH, isDemo: false })),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: 'pai-a' },
      { id: 11, nome: 'MATRIZ', empresa: 'pai-b' },
      { id: 12, nome: 'SO-B', empresa: 'pai-b' },
    ],
    interfaces: [
      { id: 20, nome: 'port1', localidade: 'MATRIZ', empresa: 'pai-a' },
      { id: 21, nome: 'port9', localidade: 'MATRIZ', empresa: 'pai-b' },
    ],
    objetos: [
      { id: 30, nome: 'SRV_A', info: 'set subnet 10.0.0.1 255.255.255.255', localidade: 'MATRIZ', empresa: 'pai-a' },
      { id: 31, nome: 'SRV_B', info: 'set subnet 10.9.0.1 255.255.255.255', localidade: 'MATRIZ', empresa: 'pai-b' },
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
        empresa_origem_uuid: 'filha-a',
        empresa_destino_uuid: 'pai-a',
      },
      {
        id: 2,
        created_at: '2026-01-02',
        nome: 'T-B',
        status: 'aberto',
        script: 'SCRIPT-B',
        script_formato: 'html',
        localidade: 'MATRIZ',
        empresa_origem_uuid: 'filha-b',
        empresa_destino_uuid: 'pai-b',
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

  it.each([
    [tasks, { type: 'updateStatus', taskId: 1, status: 'concluido' }],
    [tasks, { type: 'delete', taskId: 1 }],
    [localidades, { type: 'import', localidade: 'MATRIZ', conteudo: 'x' }],
    [localidades, { type: 'create', nome: 'NOVA' }],
    [localidades, { type: 'rename', oldName: 'MATRIZ', newName: 'X' }],
    [localidades, { type: 'delete', nome: 'MATRIZ' }],
    [interfaces, { type: 'create', localidade: 'MATRIZ', nome: 'port2' }],
    [interfaces, { type: 'rename', localidade: 'MATRIZ', oldName: 'port1', newName: 'p' }],
    [interfaces, { type: 'delete', localidade: 'MATRIZ', nome: 'port1' }],
  ])('Filha recebe 403 em ação de Pai (%#)', async (handler, body) => {
    expect((await chamar(handler, { body, token: token.filhaA })).status).toBe(403);
  });

  it('Pai recebe 403 ao criar tarefa', async () => {
    expect((await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.paiA })).status).toBe(403);
  });
});

describe('isolamento entre Pais (uuid de outra empresa no body é ignorado)', () => {
  const outra = { uuid: 'pai-b', empresa: 'pai-b', empresaPai: 'pai-b', destinataria: true };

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
    expect(loc.body).toEqual([{ nome: 'MATRIZ' }]);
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
    expect(r.body).toMatchObject({ success: true, interfaces: ['ZONA_NOVA'], objetos: [] });
    const ifs = db().linhas('interfaces');
    expect(ifs.filter((i) => i.empresa === 'pai-a').map((i) => i.nome)).toEqual(['ZONA_NOVA']);
    expect(ifs.filter((i) => i.empresa === 'pai-b').map((i) => i.nome)).toEqual(['port9']);
    expect(
      db()
        .linhas('objetos')
        .filter((o) => o.empresa === 'pai-b')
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
    ).toEqual(['pai-b/MATRIZ', 'pai-b/SO-B']);
    expect(
      db()
        .linhas('interfaces')
        .map((i) => i.empresa)
    ).toEqual(['pai-b']);
  });

  it('Filha lê a rede da própria Pai, nunca da Pai do body', async () => {
    const r = await chamar(objetos, {
      body: { type: 'list', localidade: 'MATRIZ', empresa: 'pai-b' },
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

  it('Filha não recebe o script; Pai recebe', async () => {
    const f = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.filhaA });
    expect(f.body.task).not.toHaveProperty('script');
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
      body: { type: 'createRegra', ...regra, uuid: 'filha-b', empresaPai: 'pai-b' },
      token: token.filhaA,
    });
    expect(r).toMatchObject({ status: 200, body: { message: 'Regra de firewall enviada.' } });
    expect(r.body.taskId).toEqual(expect.any(Number));
    const nova = db().linhas('tasks').at(-1);
    expect(nova).toMatchObject({
      type: 'regrafw',
      status: 'aberto',
      autor: 'a@filha',
      empresa_origem_uuid: 'filha-a',
      empresa_destino_uuid: 'pai-a',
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
    enviarEmail.mockRejectedValueOnce(Object.assign(new Error('smtp'), { code: 'EAUTH' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r).toMatchObject({ status: 200, body: { message: 'Regra de firewall enviada.' } });
    expect(db().linhas('tasks')).toHaveLength(3);
    expect(log.mock.calls.flat().join(' ')).toContain('EAUTH');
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
    expect(db().linhas('tasks').at(-1)).toMatchObject({ type: 'ip', mascara: 24, ip: '10.1.0.0' });
    expect(db().linhas('objetos').at(-1)).toMatchObject({
      nome: 'NOVO',
      info: 'set subnet 10.1.0.0 255.255.255.0',
      empresa: 'pai-a',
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
    expect((await chamar(localidades, { body: { type: 'create', nome: 'MATRIZ' }, token: token.paiA })).status).toBe(
      409
    );
    expect((await chamar(localidades, { body: { type: 'create', nome: 'FILIAL' }, token: token.paiA })).status).toBe(
      200
    );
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
      uuid: 'pai-a',
      destinataria: true,
      empresaPai_uuid: null,
      nome: 'MSP A',
    });
    const me = await chamar(account, { body: { type: 'me' }, token: r.body.token });
    expect(me.body).toMatchObject({ papel: 'pai', filhas: [{ nome: 'Cliente A', email: 'a@filha' }], pai: null });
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
    expect(linha).toContain('messageId=<falso@teste> accepted=1 rejected=0 response="250 2.0.0 OK falso"');
    expect(linha).not.toContain('token=');
    expect(linha).not.toContain('a@pai');
    log.mockRestore();
  });

  it('forgotPassword sem conta única loga o motivo e responde igual', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r0 = await chamar(account, { body: { type: 'forgotPassword', email: 'nao@existe' } });
    await db()
      .from('empresas')
      .insert([
        { id: 90, uuid: 'dup-1', nome: 'Dup 1', email: 'dup@x', senha: hash('x'), destinataria: true },
        { id: 91, uuid: 'dup-2', nome: 'Dup 2', email: 'dup@x', senha: hash('x'), destinataria: true },
        { id: 92, uuid: 'sem-senha', nome: 'Sem', email: 'sem@x', senha: null, destinataria: true },
      ]);
    const r2 = await chamar(account, { body: { type: 'forgotPassword', email: 'dup@x' } });
    const r3 = await chamar(account, { body: { type: 'forgotPassword', email: 'sem@x' } });
    expect(emails).toHaveLength(0);
    expect(r0.body).toEqual(r2.body);
    expect(r0.body).toEqual(r3.body);
    const linhas = warn.mock.calls.flat();
    expect(linhas).toContain('[account] forgotPassword: nenhuma conta única para na***@existe (0 linhas)');
    expect(linhas).toContain('[account] forgotPassword: nenhuma conta única para du***@x (2+ linhas)');
    expect(linhas).toContain('[account] forgotPassword: nenhuma conta única para se***@x (sem senha)');
    warn.mockRestore();
  });

  it('forgotPassword: falha no envio loga os detalhes do SMTP e responde igual', async () => {
    const { enviarEmail } = await import('../mailer.js');
    enviarEmail.mockRejectedValueOnce(
      Object.assign(new Error('smtp'), {
        code: 'EENVELOPE',
        responseCode: 550,
        command: 'RCPT TO',
        response: '550 5.1.1 não existe',
      })
    );
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' } });
    expect(r.status).toBe(200);
    expect(erro.mock.calls.flat().join(' ')).toContain(
      '[account] forgotPassword: falha ao enviar para a***@pai code=EENVELOPE responseCode=550 command=RCPT TO response="550 5.1.1 não existe"'
    );
    erro.mockRestore();
  });

  it('forgotPassword avisa quando o destinatário é a própria conta remetente', async () => {
    await db()
      .from('empresas')
      .insert([
        { id: 93, uuid: 'remetente', nome: 'R', email: 'ISendIt@Teste.Local', senha: hash('x'), destinataria: true },
      ]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await chamar(account, { body: { type: 'forgotPassword', email: 'ISendIt@Teste.Local' } });
    expect(warn.mock.calls.flat().join(' ')).toContain(
      'o destinatário é a própria conta remetente; o Gmail guarda esse e-mail só em Enviados'
    );
    expect(emails).toHaveLength(1);
    warn.mockRestore();
    log.mockRestore();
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
    const reset = assinarReset({ uuid: 'pai-a', senhaHash: HASH });
    expect((await chamar(account, { body: { type: 'validateToken', token: reset } })).body).toEqual({ valid: true });

    const r1 = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: 'nova-senha' } });
    expect(r1.status).toBe(200);
    const r2 = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: 'outra-senha' } });
    expect(r2.status).toBe(400);

    const login = await chamar(account, { body: { type: 'login', username: 'a@pai', password: 'nova-senha' } });
    expect(login.body.success).toBe(true);
  });

  it('setNewPassword valida o tamanho no servidor', async () => {
    const reset = assinarReset({ uuid: 'pai-a', senhaHash: HASH });
    const r = await chamar(account, { body: { type: 'setNewPassword', token: reset, newPassword: '123' } });
    expect(r).toMatchObject({ status: 400, body: { message: 'A senha deve ter pelo menos 6 caracteres.' } });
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
    empresa_origem_uuid: 'filha-a',
    empresa_destino_uuid: 'pai-a',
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
    expect(r.body.counts).toEqual({ aberto: 19, em_andamento: 0, concluido: 7, cancelado: 0, total: 26 });
    expect(r.body.tasks[0]).not.toHaveProperty('script');
    expect(Object.keys(r.body.tasks[0]).sort()).toEqual(
      ['created_at', 'empresa_origem', 'id', 'localidade', 'nome', 'status', 'type'].sort()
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
    const nova = db().linhas('tasks').at(-1);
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

  it('get: a Pai recebe script_formato; a Filha não recebe script nem formato', async () => {
    const p = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.paiA });
    expect(p.body.task).toHaveProperty('script_formato');
    const f = await chamar(tasks, { body: { type: 'get', taskId: 1 }, token: token.filhaA });
    expect(f.body.task).not.toHaveProperty('script');
    expect(f.body.task).not.toHaveProperty('script_formato');
    expect(f.body.task).not.toHaveProperty('empresa_origem_uuid');
  });

  it('busca a Filha e a Pai numa consulta só', async () => {
    db().log.length = 0;
    await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    const empresas = db().log.filter((l) => l.tabela === 'empresas');
    expect(empresas).toHaveLength(1);
    expect(empresas[0].filtros).toEqual([['uuid', ['filha-a', 'pai-a']]]);
  });

  it('Pai do token diferente da Pai do banco = 401 (entre de novo) e nada é gravado', async () => {
    db()
      .linhas('empresas')
      .find((e) => e.uuid === 'filha-a').empresaPai_uuid = 'pai-b';
    const r = await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA });
    expect(r).toMatchObject({ status: 401, body: { code: 'sessao_invalida' } });
    expect(db().linhas('tasks')).toHaveLength(2);
  });
});

describe('objetos criados por tarefa (B14)', () => {
  const criarGrupo = (nomeObj = 'GRP_NOVO') =>
    chamar(tasks, {
      body: {
        type: 'createObjeto',
        formType: 'addressGroup',
        nomeObj,
        membros: 'SRV_A, ,  OUTRO ',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });

  it('grava origem tarefa, tarefa_id e set member no formato do import', async () => {
    const r = await criarGrupo();
    expect(r.status).toBe(200);
    const objeto = db().linhas('objetos').at(-1);
    expect(objeto).toMatchObject({
      nome: 'GRP_NOVO',
      info: 'set member SRV_A, OUTRO',
      origem: 'tarefa',
      tarefa_id: r.body.taskId,
      empresa: 'pai-a',
    });
    expect(db().linhas('tasks').at(-1)).toMatchObject({ membros: 'SRV_A, OUTRO', script_formato: 'texto' });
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
    expect((await status('cancelado')).status).toBe(200);
    expect(await nomes()).toEqual(['SRV_A', 'GRP_OUTRO']);

    expect((await status('aberto')).status).toBe(200);
    expect(await nomes()).toEqual(['SRV_A', 'GRP_OUTRO']);
  });

  it('concluir não remove o objeto', async () => {
    const r = await criarGrupo();
    await chamar(tasks, {
      body: { type: 'updateStatus', taskId: r.body.taskId, status: 'concluido' },
      token: token.paiA,
    });
    expect(
      db()
        .linhas('objetos')
        .map((o) => o.nome)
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
      empresa_origem_uuid: 'filha-a',
      empresa_destino_uuid: 'pai-a',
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
    expect(de('interfaces', 'pai-a')).toEqual(['SEDE']);
    expect(de('objetos', 'pai-a')).toEqual(['SEDE']);
    expect(de('tasks', 'pai-a', 'empresa_destino_uuid')).toEqual(['SEDE', 'SEDE']);
    expect(de('interfaces', 'pai-b')).toEqual(['MATRIZ']);
    expect(de('objetos', 'pai-b')).toEqual(['MATRIZ']);

    const ifs = await chamar(interfaces, { body: { type: 'list', localidade: 'SEDE' }, token: token.filhaA });
    expect(ifs.body.map((i) => i.nome)).toEqual(['port1']);
  });

  it('renomear: 409 se o nome novo existe, 404 se o antigo não existe', async () => {
    await chamar(localidades, { body: { type: 'create', nome: 'FILIAL' }, token: token.paiA });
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
    ).toEqual(['pai-b']);
    expect(
      db()
        .linhas('tasks')
        .filter((t) => t.empresa_destino_uuid === 'pai-a')
    ).toHaveLength(2);
  });

  it('criar duplicada: o UNIQUE do banco vira 409', async () => {
    const r = await chamar(localidades, { body: { type: 'create', nome: 'MATRIZ' }, token: token.paiA });
    expect(r).toMatchObject({ status: 409, body: { code: 'duplicado' } });
  });

  it('import chama importar_config uma vez e mantém só os objetos de tarefas abertas', async () => {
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
    expect(r).toMatchObject({ status: 200, body: { objetos: ['GRP'], objetosDeTarefaMantidos: 1 } });
    expect(db().log.filter((l) => l.rpc === 'importar_config')).toHaveLength(1);
    expect(db().log.filter((l) => l.tabela)).toEqual([]);
    expect(
      db()
        .linhas('objetos')
        .filter((o) => o.empresa === 'pai-a')
        .map((o) => o.nome)
        .sort()
    ).toEqual(['DE_TAREFA_ABERTA', 'GRP']);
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
    linhaEmpresa('pai-a').idioma = 'en';
    const me = await chamar(account, { body: { type: 'me' }, token: token.paiA });
    expect(me.body.idioma).toBe('en');
    const login2 = await chamar(account, { body: { type: 'login', username: 'a@pai', password: SENHA } });
    expect(login2.body.idioma).toBe('en');
  });

  it('updatePreferencias grava só na empresa da sessão (uuid no body é ignorado)', async () => {
    const r = await chamar(account, {
      body: { type: 'updatePreferencias', idioma: 'en', uuid: 'pai-a', empresa: 'pai-a' },
      token: token.filhaA,
    });
    expect(r).toMatchObject({ status: 200, body: { idioma: 'en', message: 'Preferences saved.' } });
    expect(linhaEmpresa('filha-a').idioma).toBe('en');
    expect(linhaEmpresa('pai-a').idioma).toBeUndefined();
    expect(linhaEmpresa('filha-b').idioma).toBeUndefined();

    const auto = await chamar(account, { body: { type: 'updatePreferencias', idioma: null }, token: token.filhaA });
    expect(auto).toMatchObject({ status: 200, body: { idioma: null, message: 'Preferências salvas.' } });
    expect(linhaEmpresa('filha-a').idioma).toBeNull();
  });

  it('updatePreferencias recusa idioma fora da lista ou ausente (400) e exige login', async () => {
    for (const body of [{ idioma: 'fr' }, { idioma: 'EN' }, { idioma: 1 }, {}]) {
      const r = await chamar(account, { body: { type: 'updatePreferencias', ...body }, token: token.paiA });
      expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    }
    expect(linhaEmpresa('pai-a').idioma).toBeUndefined();
    const anonimo = await chamar(account, { body: { type: 'updatePreferencias', idioma: 'en' } });
    expect(anonimo.status).toBe(401);
  });

  it('e-mail de nova tarefa sai no idioma da Pai, não no da Filha que enviou', async () => {
    linhaEmpresa('pai-a').idioma = 'en';
    linhaEmpresa('filha-a').idioma = 'pt-BR';
    const r = await chamar(tasks, {
      body: { type: 'createRegra', ...regra, obs: 'olá <b>' },
      token: token.filhaA,
      headers: { 'x-idioma': 'pt-BR' },
    });
    // A resposta segue o idioma da tela da Filha.
    expect(r.body.message).toBe('Regra de firewall enviada.');
    expect(emails[0].subject).toBe('[ISENDIT] New firewall rule request');
    expect(emails[0].html).toContain('Script to create the rule:');
    expect(emails[0].html).toContain('<strong>Site:</strong>');
    expect(emails[0].html).not.toContain('Localidade');
    expect(emails[0].html).toContain('olá &lt;b&gt;');
    // O script vai igual, em qualquer idioma.
    expect(emails[0].html).toContain('config firewall policy');

    emails.length = 0;
    linhaEmpresa('pai-a').idioma = null;
    await chamar(tasks, { body: { type: 'createRegra', ...regra }, token: token.filhaA, headers: en });
    expect(emails[0].subject).toBe('[ISENDIT] Nova solicitação de regra de Firewall criada');
  });

  it('e-mail de objeto no idioma da Pai', async () => {
    linhaEmpresa('pai-a').idioma = 'en';
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'fqdn', nomeObj: 'SITE_X', fqdn: 'x.com', localidade: 'MATRIZ' },
      token: token.filhaA,
    });
    expect(r.status).toBe(200);
    expect(emails[0].subject).toBe('[ISENDIT] New FQDN request');
    expect(emails[0].html).toContain('Object name');
  });

  it('e-mail de recuperação: idioma salvo da empresa; sem idioma salvo, o da requisição', async () => {
    await chamar(account, { body: { type: 'forgotPassword', email: 'a@pai' }, headers: en });
    expect(emails[0].subject).toBe('Password recovery');
    expect(emails[0].text).toContain('valid for 30 minutes');

    emails.length = 0;
    linhaEmpresa('pai-a').idioma = 'pt-BR';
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
