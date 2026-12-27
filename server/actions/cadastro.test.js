/*
 * Cadastro pelo site e período de teste (migration 013): signup (resposta sempre igual, reenvio, "já tem conta",
 * convidado pendente, anti-abuso), confirmação que começa o teste, conta expirada (403 conta_inativa menos nas ações
 * marcadas), liberar_conta e as contas antigas sem limite. Supabase falso (as funções da 013 em JS), sem e-mail real.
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
  enviarEmails: vi.fn(async (lista) => {
    for (const msg of lista) emails.push(msg);
    return { ids: lista.map(() => 'falso-id') };
  }),
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { cifrarLinha } from '../campos-cifrados.js';
import { DIAS_TESTE } from '../conta.js';
import { esquecerConferencia } from '../cripto.js';
import { PERFIS_PADRAO } from '../http.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { emailDe, proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import account from '../../api/account.js';
import localidades from '../../api/localidades.js';
import tasks from '../../api/tasks.js';
import { DIAS_TESTE_PRO } from '../../src/config/planos.js';
import { accountActions } from './account.js';
import { interfacesActions, localidadesActions, objetosActions } from './rede.js';
import { tasksActions } from './tasks.js';

const db = () => banco.atual;
const SENHA = 'senha-forte';
const HASH = bcrypt.hashSync(SENHA, 4);
const AGORA = new Date('2026-12-05T12:00:00Z');
const DIA = 24 * 60 * 60 * 1000;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000b2'; // ativo da Pai A
const CARLA = 'aaaaaaaa-3333-4000-8000-0000000000c3'; // convidada pendente da Pai A

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai.example', destinataria: true, empresaPai_uuid: null },
  filhaA: {
    id: 3,
    uuid: FILHA_A,
    nome: 'Cliente A',
    email: 'a@filha.example',
    destinataria: false,
    empresaPai_uuid: PAI_A,
  },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: HASH, isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas),
      usuario({ id: BETO, empresa: PAI_A, email: 'beto@pai.example', senha: HASH, nome: 'Beto', idioma: 'en' }),
      usuario({
        id: CARLA,
        empresa: PAI_A,
        email: 'carla@pai.example',
        senha: HASH,
        nome: 'Carla',
        convite_pendente: true,
        convite_enviado_em: '2026-12-05T11:00:00Z',
      }),
    ],
    localidades: [{ id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A }],
    interfaces: [],
    objetos: [],
    tasks: [],
  });
  esquecerConferencia();
  emails.length = 0;
});
afterEach(() => vi.useRealTimers());

const acc = (body, token, headers) => chamar(account, { body, token, headers });
const novo = (extra = {}) => ({
  type: 'signup',
  empresa: 'Rede Nova',
  nome: 'Rita',
  email: 'rita@rede.example',
  idioma: 'pt-BR',
  site: '',
  abertoHa: 8000,
  ...extra,
});
const linkDo = (email) => decodeURIComponent(email.text.match(/\/convite\?token=([^\s]+)/)[1]);
const empresaNova = () =>
  db()
    .linhas('empresas')
    .find((e) => e.origem === 'cadastro');
const usuarioDe = (uuid) =>
  db()
    .linhas('usuarios')
    .find((u) => u.id === uuid);
const avancar = (ms) => vi.setSystemTime(new Date(Date.now() + ms));
const mensagem = 'Enviamos um link para rita@rede.example. Confira a caixa de entrada e o spam.';

/** Cadastra, confirma e devolve { uuid, token }. */
async function cadastrarEConfirmar() {
  await acc(novo());
  const uuid = empresaNova().uuid;
  const r = await acc({ type: 'acceptConvite', token: linkDo(emails.at(-1)), newPassword: 'minha-senha' });
  return { uuid, token: r.body.token, resposta: r };
}

describe('DIAS_TESTE', () => {
  it('é o mesmo DIAS_TESTE_PRO que o site anuncia', () => {
    expect(DIAS_TESTE).toBe(DIAS_TESTE_PRO);
    expect(DIAS_TESTE).toBe(14);
  });
});

describe('signup', () => {
  it('e-mail novo: Administradora em teste (sem prazo) + proprietário pendente com nome; e-mail de confirmação', async () => {
    const r = await acc(novo({ email: ' Rita@Rede.example ' }));
    expect(r).toMatchObject({ status: 200, body: { message: mensagem } });
    const e = claro('empresas', empresaNova());
    expect(e).toMatchObject({
      nome: 'Rede Nova',
      email: 'rita@rede.example',
      destinataria: true,
      plano: 'teste',
      origem: 'cadastro',
      acesso_ate: null,
      convite_pendente: true,
    });
    const u = usuarioDe(e.uuid);
    expect(u).toMatchObject({ nome: 'Rita', perfil: 'admin', dono: true, convite_pendente: true, idioma: 'pt-BR' });
    expect(emailDe(u)).toBe('rita@rede.example');
    expect(textoPuroNoBanco(db())).toEqual([]);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'rita@rede.example', tipo: 'cadastro' });
    expect(emails[0].subject).toBe('Confirme seu e-mail para começar no iSendIt');
    expect(emails[0].text).toContain('/convite?token=');
    expect(emails[0].text).toContain('14 dias');
    expect(usuarioDe(e.uuid).convite_enviado_em).toBeTruthy();
  });

  it('e-mail de confirmação no idioma da tela', async () => {
    await acc(novo({ idioma: 'en' }));
    expect(emails[0].subject).toBe('Confirm your e-mail to start using iSendIt');
  });

  it('mesmo e-mail de novo: antes de 60 s nada; depois reenvia e o link antigo morre; nada duplicado nem renomeado', async () => {
    await acc(novo());
    const primeiro = linkDo(emails[0]);
    avancar(30_000);
    expect(await acc(novo({ empresa: 'Outro Nome', nome: 'Outra' }))).toMatchObject({
      status: 200,
      body: { message: mensagem },
    });
    expect(emails).toHaveLength(1);
    avancar(31_000);
    expect((await acc(novo({ empresa: 'Outro Nome', nome: 'Outra', email: 'RITA@rede.example' }))).status).toBe(200);
    expect(emails).toHaveLength(2);
    expect(emails[1].tipo).toBe('cadastro');
    expect(
      db()
        .linhas('empresas')
        .filter((e) => e.origem === 'cadastro')
    ).toHaveLength(1);
    expect(empresaNova().nome).toBe('Rede Nova');
    expect(usuarioDe(empresaNova().uuid).nome).toBe('Rita');
    expect((await acc({ type: 'validateConvite', token: primeiro })).body).toEqual({ valid: false });
    expect((await acc({ type: 'validateConvite', token: linkDo(emails[1]) })).body).toMatchObject({
      valid: true,
      tipo: 'cadastro',
      empresa: 'Rede Nova',
    });
  });

  it('usuário ativo: "já tem conta" (1 por hora, só links), nada criado; mesma resposta', async () => {
    const antes = db().linhas('empresas').length;
    const r = await acc(novo({ email: 'Beto@Pai.example ' }));
    expect(r).toMatchObject({
      status: 200,
      body: { message: 'Enviamos um link para beto@pai.example. Confira a caixa de entrada e o spam.' },
    });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'beto@pai.example', tipo: 'ja_tem_conta' });
    expect(emails[0].subject).toBe('You already have an iSendIt account'); // idioma salvo do usuário
    expect(emails[0].text).toContain('/login');
    expect(emails[0].text).not.toContain('token');
    await acc(novo({ email: 'beto@pai.example' }));
    expect(emails).toHaveLength(1);
    avancar(61 * 60 * 1000);
    await acc(novo({ email: 'beto@pai.example' }));
    expect(emails).toHaveLength(2);
    expect(db().linhas('empresas')).toHaveLength(antes);
  });

  it('convidado pendente: reenvia o convite dele (regra da fase 1)', async () => {
    avancar(5 * 60 * 1000);
    expect((await acc(novo({ email: 'carla@pai.example' }))).status).toBe(200);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'carla@pai.example', tipo: 'convite_usuario' });
    expect(
      db()
        .linhas('empresas')
        .some((e) => e.origem === 'cadastro')
    ).toBe(false);
  });

  it('honeypot e envio rápido: 200 e nada criado, nenhum e-mail', async () => {
    const antes = JSON.stringify(db().tabelas.empresas);
    expect(await acc(novo({ site: 'http://spam.example' }))).toMatchObject({
      status: 200,
      body: { message: mensagem },
    });
    expect(await acc(novo({ abertoHa: 1200 }))).toMatchObject({ status: 200, body: { message: mensagem } });
    expect(await acc(novo({ abertoHa: undefined }))).toMatchObject({ status: 200 });
    expect(JSON.stringify(db().tabelas.empresas)).toBe(antes);
    expect(emails).toHaveLength(0);
  });

  it('3 por hora por IP (o 4º = 429); outro IP passa; o IP não é gravado em claro', async () => {
    const ip = { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' };
    for (let i = 1; i <= 3; i++) expect((await acc(novo({ email: `r${i}@rede.example` }), null, ip)).status).toBe(200);
    expect(await acc(novo({ email: 'r4@rede.example' }), null, ip)).toMatchObject({
      status: 429,
      body: { code: 'limite_cadastros' },
    });
    expect((await acc(novo({ email: 'r5@rede.example' }), null, { 'x-real-ip': '198.51.100.2' })).status).toBe(200);
    expect(JSON.stringify(db().tabelas.empresas)).not.toContain('203.0.113.7');
    expect(empresaNova().cadastro_ip_hash).toMatch(/^[0-9a-f]{64}$/);
    // Uma hora depois, libera.
    avancar(61 * 60 * 1000);
    expect((await acc(novo({ email: 'r6@rede.example' }), null, ip)).status).toBe(200);
  });

  it('30 por hora no total (o 31º = 429); sem IP só o limite total vale', async () => {
    for (let i = 1; i <= 30; i++) expect((await acc(novo({ email: `t${i}@rede.example` }))).status).toBe(200);
    expect(await acc(novo({ email: 't31@rede.example' }))).toMatchObject({
      status: 429,
      body: { code: 'limite_cadastros' },
    });
    // 31 cadastros (cada um com bcrypt) levam ~5 s sozinhos: com a suíte inteira em paralelo, o padrão de 5 s estoura e o
    // teste que continua rodando no fundo bagunça o banco falso dos próximos.
  }, 30_000);

  it('validação: nome da empresa (2..100), nome, e-mail e idioma', async () => {
    for (const extra of [{ empresa: 'A' }, { nome: '' }, { email: 'x' }, { idioma: 'fr' }]) {
      expect((await acc(novo(extra))).status).toBe(400);
    }
  });
});

describe('confirmação e teste', () => {
  it('aceitar o cadastro começa o teste: acesso_ate = agora + 14 dias, estado teste com 14 dias', async () => {
    const { uuid, resposta } = await cadastrarEConfirmar();
    expect(resposta).toMatchObject({
      status: 200,
      body: {
        uuid,
        destinataria: true,
        iniciouTeste: true,
        conta: { estado: 'teste', plano: 'teste', diasRestantes: 14 },
      },
    });
    expect(empresaNova().acesso_ate).toBe(new Date(AGORA.getTime() + 14 * DIA).toISOString());
    expect(empresaNova().convite_pendente).toBe(false);
    const me = await acc({ type: 'me' }, resposta.body.token);
    expect(me.body.conta).toMatchObject({ estado: 'teste', diasRestantes: 14, administradora: 'Rede Nova' });
    avancar(DIA + 1000);
    // O token de sessão dura 8 h: entra de novo.
    const login = await acc({ type: 'login', username: 'rita@rede.example', password: 'minha-senha' });
    expect(login.body.conta.diasRestantes).toBe(13);
    expect((await acc({ type: 'me' }, login.body.token)).body.conta.diasRestantes).toBe(13);
  });

  it('aceitar de novo o mesmo link = inválido; o prazo não muda', async () => {
    await acc(novo());
    const token = linkDo(emails[0]);
    await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha' });
    const ate = empresaNova().acesso_ate;
    avancar(DIA);
    expect((await acc({ type: 'acceptConvite', token, newPassword: 'outra-senha' })).status).toBe(400);
    expect(empresaNova().acesso_ate).toBe(ate);
  });

  it('o aceite de um convite comum não mexe em acesso_ate', async () => {
    const r = await acc(
      { type: 'createUsuario', nome: 'Edu', email: 'edu@pai.example', perfil: 'analista', idioma: 'pt-BR' },
      tokenDe(EMPRESAS.paiA)
    );
    expect(r.status).toBe(200);
    const aceite = await acc({ type: 'acceptConvite', token: linkDo(emails[0]), newPassword: 'minha-senha' });
    expect(aceite.body).toMatchObject({ iniciouTeste: false, conta: { estado: 'ativa' } });
    expect(
      db()
        .linhas('empresas')
        .find((e) => e.uuid === PAI_A).acesso_ate ?? null
    ).toBeNull();
  });

  it('conta antiga (sem plano, sem prazo): ativa, nada muda', async () => {
    const login = await acc({ type: 'login', username: 'a@pai.example', password: SENHA });
    expect(login.body.conta).toEqual({
      estado: 'ativa',
      plano: null,
      acessoAte: null,
      diasRestantes: null,
      administradora: 'MSP A',
      motivo: null,
    });
    expect((await acc({ type: 'listClientes' }, login.body.token)).status).toBe(200);
  });
});

describe('conta expirada', () => {
  it('login e me funcionam; o resto = 403 conta_inativa (teste_encerrado); cliente = administradora_inativa; liberar volta', async () => {
    const { uuid, token } = await cadastrarEConfirmar();
    // Um cliente da Administradora nova.
    const c = await acc(
      { type: 'createCliente', nome: 'Cli', nomeResponsavel: 'Caio', email: 'caio@cli.example', idioma: 'pt-BR' },
      token
    );
    expect(c.status).toBe(200);
    expect((await acc({ type: 'acceptConvite', token: linkDo(emails.at(-1)), newPassword: 'senha-cli' })).status).toBe(
      200
    );

    avancar(15 * DIA);
    // Os tokens de 8 h já expiraram: os dois entram de novo (o login funciona com a conta expirada).
    const loginCliente = await acc({ type: 'login', username: 'caio@cli.example', password: 'senha-cli' });
    expect(loginCliente.body.conta).toMatchObject({ estado: 'expirada', motivo: 'administradora_inativa' });
    const tokenCliente = loginCliente.body.token;
    const login = await acc({ type: 'login', username: 'rita@rede.example', password: 'minha-senha' });
    expect(login).toMatchObject({ status: 200, body: { conta: { estado: 'expirada', motivo: 'teste_encerrado' } } });
    const tk = login.body.token;
    expect((await acc({ type: 'me' }, tk)).body.conta).toMatchObject({ estado: 'expirada', motivo: 'teste_encerrado' });
    expect((await acc({ type: 'updatePreferencias', idioma: 'en' }, tk)).status).toBe(200);
    expect((await acc({ type: 'updateMeusDados', nome: 'Rita S.' }, tk)).status).toBe(200);

    const bloqueadas = [
      [tasks, { type: 'list' }],
      [localidades, { type: 'create', nome: 'X', filha: c.body.cliente.uuid }],
      [account, { type: 'createUsuario', nome: 'Edu', email: 'edu@rede.example', perfil: 'analista', idioma: 'pt-BR' }],
    ];
    for (const [handler, body] of bloqueadas) {
      expect(await chamar(handler, { body, token: tk })).toMatchObject({
        status: 403,
        body: { code: 'conta_inativa', motivo: 'teste_encerrado' },
      });
    }
    expect(await chamar(tasks, { body: { type: 'list' }, token: tokenCliente })).toMatchObject({
      status: 403,
      body: { code: 'conta_inativa', motivo: 'administradora_inativa', administradora: 'Rede Nova' },
    });
    expect((await acc({ type: 'me' }, tokenCliente)).body.conta).toMatchObject({
      estado: 'expirada',
      motivo: 'administradora_inativa',
    });

    // Liberar (o script chama liberar_conta): o mesmo token volta a funcionar na hora.
    await db().rpc('liberar_conta', { p_empresa: uuid, p_plano: 'pro', p_ate: null });
    for (const [handler, body] of bloqueadas.slice(0, 2)) {
      expect((await chamar(handler, { body, token: tk })).status).toBe(200);
    }
    expect((await chamar(tasks, { body: { type: 'list' }, token: tokenCliente })).status).toBe(200);
    expect((await acc({ type: 'me' }, tk)).body.conta).toMatchObject({ estado: 'ativa', plano: 'pro', motivo: null });
  });

  it('plano pago vencido = motivo expirada', async () => {
    const pai = db()
      .linhas('empresas')
      .find((e) => e.uuid === PAI_A);
    Object.assign(pai, { plano: 'pro', acesso_ate: new Date(AGORA.getTime() - 1000).toISOString() });
    expect(await chamar(tasks, { body: { type: 'list' }, token: tokenDe(EMPRESAS.paiA) })).toMatchObject({
      status: 403,
      body: { code: 'conta_inativa', motivo: 'expirada' },
    });
  });

  it('cada ação autenticada: só me, preferências, os próprios dados e a senha funcionam com a conta inativa', () => {
    const CONTA_INATIVA = [
      'account.me',
      'account.updatePreferencias',
      'account.updateMeusDados',
      'account.changePassword',
      'account.encerrarOutrasSessoes',
      'account.atividadeSeguranca',
      'account.mfaIniciar',
      'account.mfaConfirmar',
      'account.mfaDesativar',
      'account.mfaNovosCodigos',
    ];
    const ENDPOINTS = {
      account: accountActions,
      tasks: tasksActions,
      localidades: localidadesActions,
      interfaces: interfacesActions,
      objetos: objetosActions,
    };
    const real = [];
    for (const [endpoint, acoes] of Object.entries(ENDPOINTS)) {
      for (const [type, acao] of Object.entries(acoes)) {
        if (acao.auth === false) continue;
        expect(acao.perfis ?? PERFIS_PADRAO, `${endpoint}.${type}`).toBeTruthy();
        if (acao.contaInativa === true) real.push(`${endpoint}.${type}`);
      }
    }
    expect(real.sort()).toEqual([...CONTA_INATIVA].sort());
    // Ações públicas não dependem da conta (signup, login, convite).
    expect(accountActions.signup.auth).toBe(false);
  });
});
