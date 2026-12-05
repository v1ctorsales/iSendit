/*
 * Clientes da Administradora e convite por e-mail (migration 009), com o Supabase falso.
 * A = Administradora com os clientes; B = outra Administradora (isolamento).
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails, falhar } = vi.hoisted(() => ({ banco: { atual: null }, emails: [], falhar: { email: false } }));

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
  enviarEmail: vi.fn(async (msg) => {
    if (falhar.email) throw Object.assign(new Error('falhou'), { code: 'validation_error', status: 403 });
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { assinarConvite, assinarReset } from '../auth.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { indiceEmail } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import account from '../../api/account.js';
import tasks from '../../api/tasks.js';
import { emailDeConvite } from './clientes.js';

const db = () => banco.atual;
const HASH = bcrypt.hashSync('senha-forte', 4);

const ADM_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const ADM_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const CLI_ATIVO = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const CLI_PEND = 'aaaaaaaa-3333-4000-8000-0000000000a3';
const CLI_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';

const AGORA = new Date('2026-12-04T12:00:00Z').getTime();
const atras = (ms) => new Date(AGORA - ms).toISOString();
const DIA = 24 * 60 * 60 * 1000;

const admA = { uuid: ADM_A, nome: 'MSP A', email: 'noc@msp-a.example', destinataria: true, empresaPai_uuid: null };
const admB = { uuid: ADM_B, nome: 'MSP B', email: 'noc@msp-b.example', destinataria: true, empresaPai_uuid: null };
const ativo = {
  uuid: CLI_ATIVO,
  nome: 'Cliente Ativo',
  email: 'ativo@cliente.example',
  destinataria: false,
  empresaPai_uuid: ADM_A,
};
const tk = { admA: tokenDe(admA), admB: tokenDe(admB), ativo: tokenDe(ativo) };

function semear() {
  db().reset({
    // Impressões das chaves de teste (010): sem elas, toda escrita cifrada dá 500 configuracao.
    cripto_chaves: linhasCriptoChaves(),
    empresas: [
      { id: 1, ...admA, senha: HASH, convite_pendente: false, convite_enviado_em: null },
      { id: 2, ...admB, senha: HASH, convite_pendente: false, convite_enviado_em: null },
      { id: 3, ...ativo, senha: HASH, convite_pendente: false, convite_enviado_em: null, idioma: 'pt-BR' },
      {
        id: 4,
        uuid: CLI_PEND,
        nome: 'Cliente Pendente',
        email: 'pend@cliente.example',
        destinataria: false,
        empresaPai_uuid: ADM_A,
        senha: HASH,
        convite_pendente: true,
        convite_enviado_em: atras(2 * DIA),
        idioma: 'en',
      },
      {
        id: 5,
        uuid: CLI_B,
        nome: 'Cliente B',
        email: 'b@cliente.example',
        destinataria: false,
        empresaPai_uuid: ADM_B,
        senha: HASH,
        convite_pendente: true,
        convite_enviado_em: null,
      },
    ],
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: ADM_A, filha_uuid: CLI_ATIVO },
      { id: 11, nome: 'FILIAL', empresa: ADM_A, filha_uuid: CLI_ATIVO },
      { id: 12, nome: 'OUTRA', empresa: ADM_A, filha_uuid: CLI_PEND },
    ],
    interfaces: [
      { id: 20, nome: 'port1', localidade: 'MATRIZ', empresa: ADM_A },
      { id: 21, nome: 'port2', localidade: 'OUTRA', empresa: ADM_A },
    ],
    objetos: [{ id: 30, nome: 'SRV', info: 'set fqdn "x"', localidade: 'MATRIZ', empresa: ADM_A }],
    tasks: [
      {
        id: 1,
        created_at: '2026-11-01',
        nome: 'T1',
        status: 'aberto',
        localidade: 'MATRIZ',
        empresa_origem_uuid: CLI_ATIVO,
        empresa_destino_uuid: ADM_A,
      },
    ],
  });
  // 012: o proprietário de cada empresa, como o migrar-usuarios cria (mesmo id, e-mail, senha e convite).
  db().tabelas.usuarios = proprietariosDe(db().tabelas.empresas);
  emails.length = 0;
  falhar.email = false;
}
const usuarioDb = (id) =>
  db()
    .linhas('usuarios')
    .find((u) => u.id === id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  semear();
});
afterEach(() => vi.useRealTimers());

const acc = (body, token, headers) => chamar(account, { body, token, headers });
const empresa = (uuid) =>
  db()
    .linhas('empresas')
    .find((e) => e.uuid === uuid);
const linkDo = (email) => decodeURIComponent(email.text.match(/\/convite\?token=([^\s]+)/)[1]);
const novo = {
  type: 'createCliente',
  nome: 'Cliente Novo',
  nomeResponsavel: 'Rita Responsável',
  email: '  Novo@Cliente.Example ',
  idioma: 'en',
};
/** Empresa semeada depois do reset, com o proprietário como o migrar-usuarios criaria. */
const semearEmpresa = (linha) => {
  db().linhas('empresas').push(linha);
  db().tabelas.usuarios.push(...proprietariosDe([linha]));
};

describe('listClientes', () => {
  it('só os da Administradora, por nome, com status e localidades', async () => {
    semearEmpresa({
      id: 6,
      uuid: 'aaaaaaaa-4444-4000-8000-0000000000a4',
      nome: 'Antigo',
      email: 'antigo@cliente',
      destinataria: false,
      empresaPai_uuid: ADM_A,
      senha: HASH,
      convite_pendente: true,
      convite_enviado_em: atras(8 * DIA),
    });
    semearEmpresa({
      id: 7,
      uuid: 'aaaaaaaa-5555-4000-8000-0000000000a5',
      nome: 'Zeta',
      email: 'z@cliente',
      destinataria: false,
      empresaPai_uuid: ADM_A,
      senha: HASH,
      convite_pendente: true,
      convite_enviado_em: null,
    });
    const r = await acc({ type: 'listClientes' }, tk.admA);
    expect(r.status).toBe(200);
    expect(r.body.map((c) => [c.nome, c.status, c.localidades, c.usuarios])).toEqual([
      ['Antigo', 'expirado', [], 1],
      ['Cliente Ativo', 'ativo', ['FILIAL', 'MATRIZ'], 1],
      ['Cliente Pendente', 'pendente', ['OUTRA'], 1],
      ['Zeta', 'nao_enviado', [], 1],
    ]);
    expect(r.body[0]).not.toHaveProperty('senha');
  });

  it('cliente chamando = 403', async () => {
    expect((await acc({ type: 'listClientes' }, tk.ativo)).status).toBe(403);
  });
});

describe('createCliente', () => {
  it('cria a empresa e o proprietário pendente, e-mail minúsculo, idioma, e manda o convite', async () => {
    const r = await acc(novo, tk.admA);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      cliente: {
        nome: 'Cliente Novo',
        email: 'novo@cliente.example',
        status: 'pendente',
        localidades: [],
        usuarios: 1,
      },
      convite: { enviado: true },
    });
    const uuid = r.body.cliente.uuid;
    const c = claro('empresas', empresa(uuid));
    expect(c).toMatchObject({
      email: 'novo@cliente.example',
      destinataria: false,
      empresaPai_uuid: ADM_A,
      idioma: 'en',
      convite_pendente: true,
    });
    // 012: o proprietário (id = uuid da empresa), admin, pendente, com o nome do responsável e quem convidou.
    const u = claro('usuarios', usuarioDb(uuid));
    expect(u).toMatchObject({
      empresa_uuid: uuid,
      nome: 'Rita Responsável',
      email: 'novo@cliente.example',
      perfil: 'admin',
      dono: true,
      convite_pendente: true,
      convidado_por: ADM_A,
      idioma: 'en',
    });
    expect(u.convite_enviado_em).toBe(new Date(AGORA).toISOString());
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'novo@cliente.example', replyTo: admA.email, tipo: 'convite' });
    expect(emails[0].subject).toBe('MSP A invited you to iSendIt');
    expect(emails[0].text).toContain('http://localhost:3000/convite?token=');
  });

  it('e-mail já usado (maiúsculas, por uma Administradora, de outra Administradora) = 409 e nada criado', async () => {
    const antes = db().linhas('empresas').length;
    for (const email of ['ATIVO@cliente.example', 'noc@msp-b.example', 'b@cliente.example']) {
      const r = await acc({ ...novo, email }, tk.admA);
      expect(r).toMatchObject({ status: 409, body: { code: 'email_em_uso' } });
    }
    expect(db().linhas('empresas')).toHaveLength(antes);
    expect(emails).toHaveLength(0);
  });

  it('sem o nome do responsável = 400 e nada criado', async () => {
    const antes = db().linhas('empresas').length;
    const { nomeResponsavel: _, ...semResponsavel } = novo;
    expect(await acc(semResponsavel, tk.admA)).toMatchObject({
      status: 400,
      body: { code: 'validacao', message: 'Informe o nome do responsável.' },
    });
    expect((await acc({ ...novo, nomeResponsavel: '  ' }, tk.admA)).status).toBe(400);
    expect(db().linhas('empresas')).toHaveLength(antes);
    expect(emails).toHaveLength(0);
  });

  it('e-mail inválido e nome vazio = 400', async () => {
    expect((await acc({ ...novo, email: 'nao-e-email' }, tk.admA)).body).toMatchObject({
      code: 'validacao',
      message: 'Informe um e-mail válido.',
    });
    expect((await acc({ ...novo, nome: '  ' }, tk.admA)).status).toBe(400);
  });

  it('Resend falhando: o cliente fica criado, convite não enviado, convite_enviado_em null', async () => {
    falhar.email = true;
    const r = await acc(novo, tk.admA);
    expect(r).toMatchObject({ status: 200, body: { convite: { enviado: false }, cliente: { status: 'nao_enviado' } } });
    expect(usuarioDb(r.body.cliente.uuid).convite_enviado_em).toBeNull();
  });

  it('cliente chamando = 403', async () => {
    expect((await acc(novo, tk.ativo)).status).toBe(403);
  });

  it('31º convite na hora = 429 limite_convites', async () => {
    for (let i = 0; i < 30; i++) {
      semearEmpresa({
        id: 100 + i,
        uuid: `aaaaaaaa-9999-4000-8000-${String(i).padStart(12, '0')}`,
        email: `x${i}@x`,
        senha: HASH,
        destinataria: false,
        empresaPai_uuid: ADM_A,
        convite_pendente: true,
        convite_enviado_em: atras(10 * 60 * 1000),
      });
    }
    expect(await acc(novo, tk.admA)).toMatchObject({ status: 429, body: { code: 'limite_convites' } });
    // A outra Administradora não é afetada.
    expect((await acc({ ...novo, email: 'outro@x.example' }, tk.admB)).status).toBe(200);
  });
});

describe('convite: validar e aceitar', () => {
  const criar = async () => {
    const r = await acc(novo, tk.admA);
    return { uuid: r.body.cliente.uuid, token: linkDo(emails.at(-1)) };
  };

  it('validateConvite devolve nome, e-mail, administradora e idioma (e, desde a 012, empresa, quem e o perfil; desde a 013, o tipo)', async () => {
    const { token } = await criar();
    expect((await acc({ type: 'validateConvite', token })).body).toEqual({
      valid: true,
      nome: 'Cliente Novo',
      email: 'novo@cliente.example',
      administradora: 'MSP A',
      idioma: 'en',
      empresa: 'Cliente Novo',
      convidadoPor: 'MSP A',
      perfil: 'admin',
      precisaNome: false,
      tipo: 'convite',
    });
  });

  it('acceptConvite grava a senha, tira o pendente e devolve a sessão de cliente; o mesmo link não vale de novo', async () => {
    const { uuid, token } = await criar();
    const r = await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, uuid, destinataria: false, empresaPai_uuid: ADM_A, idioma: 'en' });
    expect(jwt.decode(r.body.token)).toMatchObject({
      sub: uuid,
      usr: uuid,
      perfil: 'admin',
      papel: 'filha',
      pai: ADM_A,
      purpose: 'session',
    });
    expect(r.body.usuario).toEqual({ id: uuid, nome: 'Rita Responsável', perfil: 'admin', dono: true });
    expect(usuarioDb(uuid).convite_pendente).toBe(false);
    expect(empresa(uuid).convite_pendente).toBe(false);
    expect(await bcrypt.compare('minha-senha', usuarioDb(uuid).senha)).toBe(true);

    expect(await acc({ type: 'acceptConvite', token, newPassword: 'outra-senha' })).toMatchObject({
      status: 400,
      body: { code: 'convite_invalido' },
    });
    expect((await acc({ type: 'validateConvite', token })).body).toEqual({ valid: false });
    // Login funciona depois do aceite.
    const login = await acc({ type: 'login', username: 'novo@cliente.example', password: 'minha-senha' });
    expect(login.status).toBe(200);
  });

  it('link de antes de um reenvio = inválido; o novo vale', async () => {
    const { uuid, token: antigo } = await criar();
    vi.setSystemTime(AGORA + 61 * 1000);
    expect((await acc({ type: 'resendConvite', uuid }, tk.admA)).body.convite.enviado).toBe(true);
    const novoToken = linkDo(emails.at(-1));
    expect((await acc({ type: 'validateConvite', token: antigo })).body.valid).toBe(false);
    expect((await acc({ type: 'acceptConvite', token: antigo, newPassword: 'senha-123' })).status).toBe(400);
    expect((await acc({ type: 'acceptConvite', token: novoToken, newPassword: 'senha-123' })).status).toBe(200);
  });

  it('link expirado (7 dias) = inválido', async () => {
    const { token } = await criar();
    vi.setSystemTime(AGORA + 7 * DIA + 1000);
    expect((await acc({ type: 'validateConvite', token })).body.valid).toBe(false);
    expect((await acc({ type: 'acceptConvite', token, newPassword: 'senha-123' })).status).toBe(400);
  });

  it('tokens de reset e de sessão não valem como convite; convite não vale no setNewPassword', async () => {
    const { uuid, token } = await criar();
    const reset = assinarReset({ uuid, senhaHash: usuarioDb(uuid).senha });
    const sessao = tokenDe(empresa(uuid));
    for (const t of [reset, sessao]) {
      expect((await acc({ type: 'validateConvite', token: t })).body.valid).toBe(false);
      expect((await acc({ type: 'acceptConvite', token: t, newPassword: 'senha-123' })).status).toBe(400);
    }
    expect((await acc({ type: 'setNewPassword', token, newPassword: 'senha-123' })).body.code).toBe('reset_invalido');
    expect(usuarioDb(uuid).convite_pendente).toBe(true);
  });

  it('convite de conta já ativa = inválido (mesmo assinado com o hash atual)', async () => {
    const t = assinarConvite({ uuid: CLI_ATIVO, senhaHash: HASH });
    expect((await acc({ type: 'validateConvite', token: t })).body.valid).toBe(false);
  });

  it('senha curta = 400 e nada muda', async () => {
    const { uuid, token } = await criar();
    expect((await acc({ type: 'acceptConvite', token, newPassword: '123' })).body.code).toBe('validacao');
    expect(usuarioDb(uuid).convite_pendente).toBe(true);
  });
});

describe('login e esqueci a senha com conta pendente', () => {
  it('login de conta pendente = 401 genérico, mesmo com a senha certa', async () => {
    const r = await acc({ type: 'login', username: 'pend@cliente.example', password: 'senha-forte' });
    expect(r).toMatchObject({ status: 401, body: { code: 'login_invalido', message: 'Usuário ou senha incorretos' } });
  });

  it('esqueci a senha de conta pendente reenvia o convite (não o reset), com a resposta genérica', async () => {
    const generica = (await acc({ type: 'forgotPassword', email: 'nao@existe' })).body;
    const r = await acc({ type: 'forgotPassword', email: 'pend@cliente.example' });
    expect(r.body).toEqual(generica);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'pend@cliente.example', tipo: 'convite' });
    expect(emails[0].text).toContain('/convite?token=');
    // Antes de 60 s, nada sai (a resposta continua igual).
    expect((await acc({ type: 'forgotPassword', email: 'pend@cliente.example' })).body).toEqual(generica);
    expect(emails).toHaveLength(1);
  });
});

describe('resendConvite', () => {
  it('antes de 60 s = 429 com os segundos', async () => {
    usuarioDb(CLI_PEND).convite_enviado_em = atras(20 * 1000);
    const r = await acc({ type: 'resendConvite', uuid: CLI_PEND }, tk.admA);
    expect(r).toMatchObject({ status: 429, body: { code: 'aguarde_reenvio', segundos: 40 } });
  });

  it('cliente ativo = 400 ja_ativo; cliente de B = 404', async () => {
    expect((await acc({ type: 'resendConvite', uuid: CLI_ATIVO }, tk.admA)).body.code).toBe('ja_ativo');
    expect((await acc({ type: 'resendConvite', uuid: CLI_B }, tk.admA)).status).toBe(404);
    expect((await acc({ type: 'resendConvite', uuid: ADM_B }, tk.admA)).status).toBe(404);
  });

  it('reenvia no idioma do cliente e grava o envio', async () => {
    const r = await acc({ type: 'resendConvite', uuid: CLI_PEND }, tk.admA);
    expect(r.body).toMatchObject({
      convite: { enviado: true },
      message: 'Convite reenviado para pend@cliente.example.',
    });
    expect(emails[0].subject).toBe('MSP A invited you to iSendIt');
    expect(usuarioDb(CLI_PEND).convite_enviado_em).toBe(new Date(AGORA).toISOString());
  });
});

describe('updateCliente', () => {
  it('nome muda sempre', async () => {
    const r = await acc({ type: 'updateCliente', uuid: CLI_ATIVO, nome: 'Novo Nome' }, tk.admA);
    expect(r).toMatchObject({ status: 200, body: { cliente: { nome: 'Novo Nome', status: 'ativo' } } });
    expect(emails).toHaveLength(0);
  });

  it('e-mail de cliente ativo = 400 email_bloqueado e nada muda', async () => {
    const r = await acc({ type: 'updateCliente', uuid: CLI_ATIVO, nome: 'X', email: 'novo@x.example' }, tk.admA);
    expect(r.body.code).toBe('email_bloqueado');
    expect(empresa(CLI_ATIVO)).toMatchObject({ nome: 'Cliente Ativo', email: 'ativo@cliente.example' });
  });

  it('e-mail de pendente muda e reenvia para o novo; o link anterior morre', async () => {
    const r = await acc({ type: 'updateCliente', uuid: CLI_PEND, email: 'Novo@Pend.example' }, tk.admA);
    expect(r).toMatchObject({
      status: 200,
      body: { convite: { enviado: true }, cliente: { email: 'novo@pend.example' } },
    });
    expect(emails[0].to).toBe('novo@pend.example');
    // 012: o login (proprietário) e o contato (empresa) mudam juntos; o link anterior morre (senha aleatória nova).
    expect(claro('usuarios', usuarioDb(CLI_PEND)).email).toBe('novo@pend.example');
    expect(claro('empresas', empresa(CLI_PEND)).email).toBe('novo@pend.example');
    expect(usuarioDb(CLI_PEND).senha).not.toBe(HASH);
  });

  it('e-mail em uso = 409; cliente de B = 404', async () => {
    expect(
      (await acc({ type: 'updateCliente', uuid: CLI_PEND, email: 'ATIVO@cliente.example' }, tk.admA)).body.code
    ).toBe('email_em_uso');
    expect((await acc({ type: 'updateCliente', uuid: CLI_B, nome: 'X' }, tk.admA)).status).toBe(404);
    expect(empresa(CLI_B).nome).toBe('Cliente B');
  });
});

describe('deleteCliente', () => {
  it('sem a caixa: localidades ficam sem cliente, interfaces e objetos intactos, tarefas ficam', async () => {
    const r = await acc({ type: 'deleteCliente', uuid: CLI_ATIVO }, tk.admA);
    expect(r).toMatchObject({
      status: 200,
      body: { localidadesExcluidas: 0, localidadesSemCliente: 2, message: 'Cliente "Cliente Ativo" excluído.' },
    });
    expect(empresa(CLI_ATIVO)).toBeUndefined();
    expect(
      db()
        .linhas('localidades')
        .filter((l) => ['MATRIZ', 'FILIAL'].includes(l.nome))
    ).toEqual([expect.objectContaining({ filha_uuid: null }), expect.objectContaining({ filha_uuid: null })]);
    expect(db().linhas('interfaces')).toHaveLength(2);
    expect(db().linhas('objetos')).toHaveLength(1);
    expect(db().linhas('tasks')).toHaveLength(1);
  });

  it('com a caixa: só as localidades dele (e interfaces/objetos) somem', async () => {
    const r = await acc({ type: 'deleteCliente', uuid: CLI_ATIVO, excluirLocalidades: true }, tk.admA);
    expect(r.body).toMatchObject({ localidadesExcluidas: 2, interfaces: 1, objetos: 1 });
    expect(
      db()
        .linhas('localidades')
        .map((l) => l.nome)
    ).toEqual(['OUTRA']);
    expect(
      db()
        .linhas('interfaces')
        .map((i) => i.nome)
    ).toEqual(['port2']);
    expect(db().linhas('tasks')).toHaveLength(1);
  });

  it('cliente de B ou uma Administradora = 404; cliente chamando = 403', async () => {
    expect((await acc({ type: 'deleteCliente', uuid: CLI_B }, tk.admA)).status).toBe(404);
    expect((await acc({ type: 'deleteCliente', uuid: ADM_B }, tk.admA)).status).toBe(404);
    expect((await acc({ type: 'deleteCliente', uuid: CLI_PEND }, tk.ativo)).status).toBe(403);
    expect(empresa(CLI_B)).toBeDefined();
  });

  it('depois de excluído: me com o token dele = 401 e createRegra = 404', async () => {
    await acc({ type: 'deleteCliente', uuid: CLI_ATIVO }, tk.admA);
    expect(await acc({ type: 'me' }, tk.ativo)).toMatchObject({ status: 401, body: { code: 'sessao_invalida' } });
    const r = await chamar(tasks, {
      body: {
        type: 'createRegra',
        nomeRegra: 'R',
        porta: 'HTTPS',
        interfaceOrigem: 'port1',
        interfaceDestino: 'any',
        objetoorigem: 'SRV',
        objetodestino: 'all',
        action: 'accept',
        localidade: 'MATRIZ',
      },
      token: tk.ativo,
    });
    expect([401, 404]).toContain(r.status);
    expect(db().linhas('tasks')).toHaveLength(1);
  });
});

describe('me da Administradora', () => {
  it('cada cliente traz o status', async () => {
    const r = await acc({ type: 'me' }, tk.admA);
    expect(r.body.filhas.map((f) => [f.nome, f.status, f.localidades])).toEqual([
      ['Cliente Ativo', 'ativo', 2],
      ['Cliente Pendente', 'pendente', 1],
    ]);
  });
});

describe('e-mail do convite', () => {
  it('escapa tudo no HTML e tem versão texto', () => {
    const e = emailDeConvite('pt-BR', {
      administradora: '<b>MSP</b>',
      cliente: 'A & B',
      email: 'x@y',
      link: 'http://l/convite?token=a"b',
    });
    expect(e.subject).toBe('<b>MSP</b> convidou você para o iSendIt');
    expect(e.html).toContain('&lt;b&gt;MSP&lt;/b&gt;');
    expect(e.html).toContain('A &amp; B');
    expect(e.html).toContain('token=a&quot;b');
    expect(e.html).not.toContain('<b>MSP</b>');
    expect(e.text).toContain('http://l/convite?token=a"b');
    expect(e.text).toContain('Se você não esperava este convite, ignore este e-mail.');
  });
});

describe('e-mails cifrados (010)', () => {
  const LEGADO = { tasks: [1], objetos: [30] };
  const cifrarEmpresas = () => {
    db().tabelas.empresas = db().tabelas.empresas.map((e) => cifrarLinha('empresas', e));
  };

  it('createCliente grava o e-mail cifrado com o hash normalizado; nada em texto puro', async () => {
    cifrarEmpresas();
    const r = await acc(novo, tk.admA);
    expect(r).toMatchObject({ status: 200, body: { cliente: { email: 'novo@cliente.example' } } });
    const c = empresa(r.body.cliente.uuid);
    expect(c.email).toMatch(/^enc:v1:/);
    expect(c.email_hash).toBe(indiceEmail('NOVO@cliente.example'));
    expect(JSON.stringify(db().linhas('empresas'))).not.toContain('cliente.example');
    expect(textoPuroNoBanco(db(), { ignorar: LEGADO })).toEqual([]);
    expect(db().log.filter((l) => l.rpc === 'criar_cliente')).toEqual([]);
    expect(emails[0]).toMatchObject({ to: 'novo@cliente.example', replyTo: 'noc@msp-a.example' });
  });

  it.each([
    ['cifrado', true],
    ['legado', false],
  ])('e-mail em uso (%s, em maiúsculas) = 409 e nada criado', async (_, cifrar) => {
    if (cifrar) cifrarEmpresas();
    const antes = db().linhas('empresas').length;
    for (const email of ['ATIVO@cliente.example', ' noc@MSP-b.example', 'b@cliente.example']) {
      expect(await acc({ ...novo, email }, tk.admA)).toMatchObject({ status: 409, body: { code: 'email_em_uso' } });
    }
    expect(db().linhas('empresas')).toHaveLength(antes);
  });

  it('listClientes, me, validateConvite e updateCliente com e-mails cifrados', async () => {
    cifrarEmpresas();
    const lista = await acc({ type: 'listClientes' }, tk.admA);
    expect(lista.body.map((c) => c.email)).toEqual(['ativo@cliente.example', 'pend@cliente.example']);
    const me = await acc({ type: 'me' }, tk.ativo);
    expect(me.body).toMatchObject({ email: 'ativo@cliente.example', pai: { email: 'noc@msp-a.example' } });

    const up = await acc({ type: 'updateCliente', uuid: CLI_PEND, email: 'Trocado@Cliente.example' }, tk.admA);
    expect(up).toMatchObject({ status: 200, body: { cliente: { email: 'trocado@cliente.example' } } });
    const c = empresa(CLI_PEND);
    expect(c.email).toMatch(/^enc:v1:/);
    expect(c.email_hash).toBe(indiceEmail('trocado@cliente.example'));
    expect(emails.at(-1).to).toBe('trocado@cliente.example');

    const v = await acc({ type: 'validateConvite', token: linkDo(emails.at(-1)) });
    expect(v.body).toMatchObject({ valid: true, email: 'trocado@cliente.example', administradora: 'MSP A' });
    expect(textoPuroNoBanco(db(), { ignorar: LEGADO })).toEqual([]);
  });

  it('esqueci a senha de conta pendente cifrada reenvia o convite para o e-mail decifrado', async () => {
    cifrarEmpresas();
    vi.setSystemTime(AGORA + 60 * 1000);
    const r = await acc({ type: 'forgotPassword', email: 'PEND@cliente.example' });
    expect(r.status).toBe(200);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'pend@cliente.example', tipo: 'convite', replyTo: 'noc@msp-a.example' });
  });

  it('aceitar o convite de conta cifrada entra pelo login sem diferenciar maiúsculas', async () => {
    cifrarEmpresas();
    const token = assinarConvite({ uuid: CLI_PEND, senhaHash: usuarioDb(CLI_PEND).senha });
    // Proprietário migrado (012) não tem nome: o convite pede (precisaNome) e o aceite sem nome = 400, nada muda.
    expect((await acc({ type: 'validateConvite', token })).body).toMatchObject({ valid: true, precisaNome: true });
    expect(await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha' })).toMatchObject({
      status: 400,
      body: { code: 'validacao' },
    });
    expect(usuarioDb(CLI_PEND).convite_pendente).toBe(true);
    const ok = await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha', nome: ' Paula ' });
    expect(ok).toMatchObject({ status: 200, body: { usuario: { nome: 'Paula' } } });
    expect(usuarioDb(CLI_PEND).nome).toBe('Paula');
    const login = await acc({ type: 'login', username: ' Pend@Cliente.Example', password: 'minha-senha' });
    expect(login).toMatchObject({ status: 200, body: { uuid: CLI_PEND } });
    expect(claro('empresas', empresa(CLI_PEND)).email).toBe('pend@cliente.example');
  });
});
