/*
 * Verificação em duas etapas (migration 022): ativação, login em duas etapas, limites, códigos de recuperação e o reset
 * por um Admin. Supabase falso em memória, sem e-mail real.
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
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import account from '../../api/account.js';
import { assinarConvite, assinarDesafio, assinarReset } from '../auth.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { criptoPadrao, esquecerConferencia } from '../cripto.js';
import { hashDoCodigo, normalizarCodigo } from '../mfa.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import { codigoDoPasso, passoDe } from '../totp.js';

const PAI = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';
const ANA = 'aaaaaaaa-5555-4000-8000-0000000000a5'; // admin da Administradora
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000b2'; // analista da Administradora
const DANI = 'aaaaaaaa-4444-4000-8000-0000000000d4'; // analista do cliente
const SENHA = 'segredo-1';
const HASH = bcrypt.hashSync(SENHA, 4);
const INICIO = new Date('2026-12-27T15:30:00Z').getTime();

const EMPRESAS = {
  pai: { id: 1, uuid: PAI, nome: 'MSP', email: 'a@pai.example', destinataria: true, empresaPai_uuid: null },
  filha: { id: 2, uuid: FILHA, nome: 'Cli', email: 'a@cli.example', destinataria: false, empresaPai_uuid: PAI },
  paiB: { id: 3, uuid: PAI_B, nome: 'MSP B', email: 'b@pai.example', destinataria: true, empresaPai_uuid: null },
  filhaB: { id: 4, uuid: FILHA_B, nome: 'Cli B', email: 'b@cli.example', destinataria: false, empresaPai_uuid: PAI_B },
};
const QUEM = {
  pai: () => tokenDe(EMPRESAS.pai),
  ana: () => tokenDe(EMPRESAS.pai, { id: ANA }),
  beto: () => tokenDe(EMPRESAS.pai, { id: BETO, perfil: 'analista' }),
  filha: () => tokenDe(EMPRESAS.filha),
  dani: () => tokenDe(EMPRESAS.filha, { id: DANI, perfil: 'analista' }),
};

const db = () => banco.atual;
const u = (id) =>
  db()
    .linhas('usuarios')
    .find((x) => x.id === id);
const tipos = (id) =>
  db()
    .linhas('eventos_seguranca')
    .filter((e) => e.usuario_id === id)
    .map((e) => e.tipo);
const acc = (body, token, headers = {}) =>
  chamar(account, { body, token, headers: { 'x-forwarded-for': '203.0.113.7', ...headers } });
const entrar = (username, password = SENHA) => acc({ type: 'login', username, password });
const loginMfa = (desafio, codigo) => acc({ type: 'loginMfa', desafio, codigo });
const avancar = (segundos) => vi.setSystemTime(new Date(Date.now() + segundos * 1000));
/** Código do app agora (ou `d` intervalos à frente). */
const codigo = (segredo, d = 0) => codigoDoPasso(segredo, passoDe(Date.now()) + d);
/** Um código que não vale em nenhum dos 3 intervalos aceitos. */
const errado = (segredo) => {
  const validos = [-1, 0, 1].map((d) => codigo(segredo, d));
  return ['000000', '111111', '222222', '333333'].find((c) => !validos.includes(c));
};

/** Liga a verificação e avança um intervalo (o código da ativação já foi gasto). */
async function ativar(token) {
  const { segredo } = (await acc({ type: 'mfaIniciar', senha: SENHA }, token)).body;
  const r = await acc({ type: 'mfaConfirmar', codigo: codigo(segredo) }, token);
  expect(r.status).toBe(200);
  avancar(30);
  emails.length = 0;
  return { segredo, ...r.body };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INICIO));
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: HASH, isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas),
      usuario({ id: ANA, empresa: PAI, email: 'ana@pai.example', senha: HASH, nome: 'Ana', perfil: 'admin' }),
      usuario({ id: BETO, empresa: PAI, email: 'beto@pai.example', senha: HASH, nome: 'Beto' }),
      usuario({ id: DANI, empresa: FILHA, email: 'dani@cli.example', senha: HASH, nome: 'Dani', idioma: 'en' }),
    ],
    localidades: [],
  });
  esquecerConferencia();
  emails.length = 0;
  for (const metodo of ['warn', 'error', 'log']) vi.spyOn(console, metodo).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('normalizarCodigo', () => {
  it('6 dígitos = app; 16 de base32 = recuperação; o resto = null', () => {
    expect(normalizarCodigo(' 123 456 ')).toEqual({ tipo: 'totp', valor: '123456' });
    expect(normalizarCodigo('abcd-efgh-2345-wxyz')).toEqual({ tipo: 'recuperacao', valor: 'ABCDEFGH2345WXYZ' });
    for (const ruim of ['', '12345', '1234567', 'ABCD-EFGH-2345-WXY1', 'ABCD', null]) {
      expect(normalizarCodigo(ruim), String(ruim)).toBeNull();
    }
  });
});

describe('ativação', () => {
  it('completa: segredo cifrado e só na resposta de mfaIniciar, 10 códigos, sessão antiga cai', async () => {
    const token = QUEM.beto();
    expect((await acc({ type: 'me' }, token)).body.usuario.mfa).toEqual({
      ativa: false,
      ativadaEm: null,
      codigosRestantes: 0,
    });
    const ini = await acc({ type: 'mfaIniciar', senha: SENHA }, token);
    const { segredo, otpauth } = ini.body;
    expect(otpauth).toBe(
      `otpauth://totp/iSendIt:beto%40pai.example?secret=${segredo}&issuer=iSendIt&algorithm=SHA1&digits=6&period=30`
    );
    // Só abrir o QR não liga nada.
    expect((await acc({ type: 'me' }, token)).body.usuario.mfa.ativa).toBe(false);
    expect((await entrar('beto@pai.example')).body.token).toBeTruthy();
    expect(u(BETO).mfa_segredo).toMatch(/^enc:v/);
    expect(criptoPadrao.decifrar(u(BETO).mfa_segredo, { tabela: 'usuarios', coluna: 'mfa_segredo' })).toBe(segredo);

    const conf = await acc({ type: 'mfaConfirmar', codigo: codigo(segredo) }, token);
    expect(conf.status).toBe(200);
    expect(Object.keys(conf.body).sort()).toEqual(['codigos', 'token']);
    expect(new Set(conf.body.codigos).size).toBe(10);
    for (const c of conf.body.codigos) expect(c).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);

    expect((await acc({ type: 'me' }, token)).status).toBe(401);
    const me = await acc({ type: 'me' }, conf.body.token);
    expect(me.body.usuario.mfa).toEqual({
      ativa: true,
      ativadaEm: '2026-12-27T15:30:00.000Z',
      codigosRestantes: 10,
    });
    expect(tipos(BETO)).toEqual(['login', 'mfa_ativada']);
    expect(emails.map((e) => [e.to, e.subject])).toEqual([
      ['beto@pai.example', 'Verificação em duas etapas ativada no iSendIt'],
    ]);

    // Nada em claro no banco, nas outras respostas, nos e-mails nem nos logs.
    expect(textoPuroNoBanco(db())).toEqual([]);
    const lista = await acc({ type: 'listUsuarios' }, QUEM.pai());
    const login = await entrar('beto@pai.example');
    // eslint-disable-next-line no-console
    const logs = [...console.log.mock.calls, ...console.warn.mock.calls, ...console.error.mock.calls];
    const tudo = JSON.stringify([conf.body, me.body, lista.body, login.body, emails, logs, db().tabelas]);
    expect(tudo).not.toContain(segredo);
    expect(JSON.stringify([lista.body, me.body, login.body])).not.toContain('enc:v');
    const guardado = JSON.stringify(db().linhas('usuario_mfa_codigos'));
    for (const c of conf.body.codigos) expect(guardado).not.toContain(c.replaceAll('-', ''));
    expect(lista.body.filter((x) => x.mfaAtiva).map((x) => x.id)).toEqual([BETO]);
  });

  it('senha errada = 400 e não grava segredo; já ativa = 409', async () => {
    const token = QUEM.beto();
    expect(await acc({ type: 'mfaIniciar', senha: 'errada' }, token)).toMatchObject({
      status: 400,
      body: { code: 'senha_atual_incorreta' },
    });
    expect(u(BETO).mfa_segredo ?? null).toBeNull();
    const { token: novo } = await ativar(token);
    expect((await acc({ type: 'mfaIniciar', senha: SENHA }, novo)).body.code).toBe('mfa_ja_ativa');
    expect((await acc({ type: 'mfaConfirmar', codigo: '123456' }, novo)).body.code).toBe('mfa_ja_ativa');
  });

  it('sem iniciar, ou com o segredo trocado no meio = 409 mfa_reinicie', async () => {
    const token = QUEM.beto();
    expect(await acc({ type: 'mfaConfirmar', codigo: '123456' }, token)).toMatchObject({
      status: 409,
      body: { code: 'mfa_reinicie' },
    });
    const { segredo } = (await acc({ type: 'mfaIniciar', senha: SENHA }, token)).body;
    // Outra aba reinicia entre a leitura e a gravação.
    const original = db().rpc;
    vi.spyOn(db(), 'rpc').mockImplementation((nome, args) => {
      if (nome === 'mfa_ativar') Object.assign(u(BETO), cifrarLinha('usuarios', { mfa_segredo: 'A'.repeat(32) }));
      return original(nome, args);
    });
    expect(await acc({ type: 'mfaConfirmar', codigo: codigo(segredo) }, token)).toMatchObject({
      status: 409,
      body: { code: 'mfa_reinicie' },
    });
    expect(u(BETO).mfa_ativado_em ?? null).toBeNull();
  });

  it('chamar de novo troca o segredo: o código do antigo não conclui; código de recuperação também não', async () => {
    const token = QUEM.beto();
    const antigo = (await acc({ type: 'mfaIniciar', senha: SENHA }, token)).body.segredo;
    const novo = (await acc({ type: 'mfaIniciar', senha: SENHA }, token)).body.segredo;
    expect(novo).not.toBe(antigo);
    for (const c of [errado(novo), 'ABCD-EFGH-2345-WXYZ', 'abc']) {
      expect(await acc({ type: 'mfaConfirmar', codigo: c }, token)).toMatchObject({
        status: 400,
        body: { code: 'mfa_codigo_invalido' },
      });
    }
    expect((await acc({ type: 'mfaConfirmar', codigo: codigo(novo) }, token)).status).toBe(200);
  });
});

describe('login em duas etapas', () => {
  it('quem não ligou entra como antes, campo a campo', async () => {
    const r = await entrar('beto@pai.example');
    expect(r.body).toEqual({
      success: true,
      token: expect.any(String),
      uuid: PAI,
      destinataria: true,
      empresaPai_uuid: null,
      nome: 'MSP',
      idioma: null,
      usuario: { id: BETO, nome: 'Beto', perfil: 'analista', dono: false },
      conta: expect.objectContaining({ estado: 'ativa' }),
    });
  });

  it('a senha certa só devolve o desafio, sem contar como acesso; o código abre a sessão', async () => {
    const { segredo } = await ativar(QUEM.beto());
    const antes = tipos(BETO).length;
    const r = await entrar('beto@pai.example');
    expect(r).toMatchObject({ status: 200, body: { mfa: true } });
    expect(Object.keys(r.body).sort()).toEqual(['desafio', 'mfa']);
    expect(u(BETO).ultimo_acesso_em).toBeNull();
    expect(tipos(BETO)).toHaveLength(antes);
    expect(
      db()
        .linhas('tentativas_acesso')
        .filter((x) => x.chave.startsWith('login:'))
    ).toEqual([]);

    const s = await loginMfa(r.body.desafio, codigo(segredo));
    expect(s.body).toMatchObject({ success: true, uuid: PAI, usuario: { id: BETO } });
    expect((await acc({ type: 'me' }, s.body.token)).status).toBe(200);
    expect(u(BETO).ultimo_acesso_em).toBeTruthy();
    expect(tipos(BETO).at(-1)).toBe('login');
    expect(
      db()
        .linhas('tentativas_acesso')
        .filter((x) => x.chave.startsWith('mfa'))
    ).toEqual([]);
  });

  it('desafio, sessão, reset e convite não valem uns pelos outros', async () => {
    const { segredo } = await ativar(QUEM.beto());
    const { desafio } = (await entrar('beto@pai.example')).body;
    expect((await acc({ type: 'me' }, desafio)).status).toBe(401);
    expect((await acc({ type: 'setNewPassword', token: desafio, newPassword: 'abcdefg!' })).body.code).toBe(
      'reset_invalido'
    );
    expect((await acc({ type: 'validateConvite', token: desafio })).body).toEqual({ valid: false });
    const outros = [
      tokenDe(EMPRESAS.pai, { id: BETO, perfil: 'analista', sessao_versao: 2 }),
      assinarReset({ uuid: BETO, senhaHash: HASH }),
      assinarConvite({ uuid: BETO, senhaHash: HASH }),
      'lixo',
    ];
    for (const token of outros) {
      expect(await loginMfa(token, codigo(segredo))).toMatchObject({
        status: 400,
        body: { code: 'mfa_desafio_invalido' },
      });
    }
  });

  it('desafio vencido, de antes de trocar a senha ou com a verificação desligada = 400', async () => {
    const { segredo } = await ativar(QUEM.beto());
    const { desafio } = (await entrar('beto@pai.example')).body;
    const recusa = { status: 400, body: { code: 'mfa_desafio_invalido' } };
    avancar(301);
    expect(await loginMfa(desafio, codigo(segredo))).toMatchObject(recusa);

    const outro = (await entrar('beto@pai.example')).body.desafio;
    const token = assinarReset({ uuid: BETO, senhaHash: HASH });
    expect((await acc({ type: 'setNewPassword', token, newPassword: 'abcdefg!' })).status).toBe(200);
    expect(await loginMfa(outro, codigo(segredo))).toMatchObject(recusa);
    // Redefinir a senha não desliga a verificação.
    expect((await entrar('beto@pai.example', 'abcdefg!')).body).toMatchObject({ mfa: true });

    const semMfa = assinarDesafio({ uuid: ANA, senhaHash: HASH });
    expect(await loginMfa(semMfa, '123456')).toMatchObject(recusa);
  });

  it('um código não vale duas vezes, nem o da ativação, nem em dois pedidos simultâneos', async () => {
    const { segredo } = await ativar(QUEM.beto());
    const { desafio } = (await entrar('beto@pai.example')).body;
    // O código da ativação ainda está na janela, mas já foi gasto.
    expect((await loginMfa(desafio, codigo(segredo, -1))).body.code).toBe('mfa_codigo_usado');
    const c = codigo(segredo);
    const dois = await Promise.all([loginMfa(desafio, c), loginMfa(desafio, c)]);
    expect(dois.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await loginMfa(desafio, c)).toMatchObject({ status: 400, body: { code: 'mfa_codigo_usado' } });
    avancar(30);
    expect((await loginMfa(desafio, codigo(segredo))).status).toBe(200);
  });

  it('código de recuperação: vale uma vez, só para a dona dele, com evento e e-mail', async () => {
    const beto = await ativar(QUEM.beto());
    const dani = await ativar(QUEM.dani());
    const { desafio } = (await entrar('beto@pai.example')).body;
    expect((await loginMfa(desafio, dani.codigos[0])).body.code).toBe('mfa_codigo_invalido');
    const digitado = beto.codigos[0].toLowerCase().replaceAll('-', ' ');
    expect((await loginMfa(desafio, digitado)).status).toBe(200);
    expect((await loginMfa(desafio, beto.codigos[0])).body.code).toBe('mfa_codigo_invalido');
    expect(tipos(BETO).slice(-2).sort()).toEqual(['login', 'mfa_codigo_recuperacao']);
    expect(emails).toHaveLength(1);
    expect(emails[0].text).toContain('Códigos que restam: 9.');
    expect(JSON.stringify(emails)).not.toContain(beto.codigos[0]);
    const usado = db()
      .linhas('usuario_mfa_codigos')
      .find((x) => x.codigo_hash === hashDoCodigo(BETO, beto.codigos[0].replaceAll('-', '')));
    expect(usado.usado_em).toBeTruthy();
  });
});

describe('limites', () => {
  it('6º erro = 429 mesmo com o código certo; um e-mail e um evento só; vence em 15 min', async () => {
    const { segredo, codigos } = await ativar(QUEM.beto());
    const { desafio } = (await entrar('beto@pai.example')).body;
    // Os dois tipos de código contam no mesmo limite.
    for (const c of [errado(segredo), 'ABCD-EFGH-2345-WXYZ', 'xyz', errado(segredo), errado(segredo)]) {
      expect((await loginMfa(desafio, c)).status).toBe(400);
    }
    for (const c of [codigo(segredo), codigos[0], codigo(segredo)]) {
      expect(await loginMfa(desafio, c)).toMatchObject({
        status: 429,
        body: { code: 'muitas_tentativas', segundos: 900 },
      });
    }
    expect(emails.map((e) => e.subject)).toEqual(['Tentativas de entrar na sua conta do iSendIt']);
    expect(tipos(BETO).filter((t) => t === 'mfa_bloqueio')).toHaveLength(1);
    avancar(901);
    const novo = (await entrar('beto@pai.example')).body.desafio;
    expect((await loginMfa(novo, codigo(segredo))).status).toBe(200);
  });

  it('20 erros em 24 h bloqueiam mesmo respeitando os 15 min', async () => {
    const { segredo } = await ativar(QUEM.beto());
    for (let bloco = 0; bloco < 4; bloco++) {
      const { desafio } = (await entrar('beto@pai.example')).body;
      for (let i = 0; i < 5; i++) expect((await loginMfa(desafio, errado(segredo))).status).toBe(400);
      avancar(901);
    }
    const { desafio } = (await entrar('beto@pai.example')).body;
    const r = await loginMfa(desafio, codigo(segredo));
    expect(r.status).toBe(429);
    expect(r.body.segundos).toBeGreaterThan(80_000);
  });

  it('nas ações da aba Segurança: mesmo limite, evento sem e-mail; senha errada não gasta código', async () => {
    const { segredo, token } = await ativar(QUEM.beto());
    const c = codigo(segredo);
    const desativar = (senha, cod) => acc({ type: 'mfaDesativar', senha, codigo: cod }, token);
    expect((await desativar('errada', c)).body.code).toBe('senha_atual_incorreta');
    expect(
      db()
        .linhas('tentativas_acesso')
        .some((x) => x.chave.startsWith('mfa'))
    ).toBe(false);
    for (let i = 0; i < 5; i++) expect((await desativar(SENHA, errado(segredo))).status).toBe(400);
    expect((await desativar(SENHA, c)).status).toBe(429);
    expect(tipos(BETO).filter((t) => t === 'mfa_bloqueio')).toHaveLength(1);
    expect(emails).toEqual([]);
  });
});

describe('desativar e novos códigos', () => {
  it('desativar com o app: apaga segredo e códigos, derruba as sessões, avisa; o login volta a ser direto', async () => {
    const { segredo, token } = await ativar(QUEM.dani());
    const r = await acc({ type: 'mfaDesativar', senha: SENHA, codigo: codigo(segredo) }, token);
    expect(Object.keys(r.body)).toEqual(['token']);
    expect(u(DANI)).toMatchObject({ mfa_segredo: null, mfa_ativado_em: null, mfa_ultimo_passo: null });
    expect(db().linhas('usuario_mfa_codigos')).toEqual([]);
    expect((await acc({ type: 'me' }, token)).status).toBe(401);
    expect((await acc({ type: 'me' }, r.body.token)).body.usuario.mfa.ativa).toBe(false);
    expect(emails.map((e) => e.subject)).toEqual(['Two-factor authentication turned off in iSendIt']);
    expect(tipos(DANI).at(-1)).toBe('mfa_desativada');
    expect((await entrar('dani@cli.example')).body.token).toBeTruthy();
    expect((await acc({ type: 'mfaDesativar', senha: SENHA, codigo: '123456' }, r.body.token)).body.code).toBe(
      'mfa_inativa'
    );
  });

  it('novos códigos: os antigos param de valer e a sessão continua; aceita recuperação', async () => {
    const { token, codigos } = await ativar(QUEM.beto());
    const r = await acc({ type: 'mfaNovosCodigos', senha: SENHA, codigo: codigos[0] }, token);
    expect(r.body.codigos).toHaveLength(10);
    expect(tipos(BETO).slice(-2)).toEqual(['mfa_codigo_recuperacao', 'mfa_codigos_novos']);
    expect(emails[0].text).toContain('Códigos que restam: 10.');
    expect((await acc({ type: 'me' }, token)).body.usuario.mfa.codigosRestantes).toBe(10);
    const { desafio } = (await entrar('beto@pai.example')).body;
    expect((await loginMfa(desafio, codigos[1])).status).toBe(400);
    expect((await loginMfa(desafio, r.body.codigos[1])).status).toBe(200);
  });

  it('funcionam com a conta inativa', async () => {
    const empresa = db()
      .linhas('empresas')
      .find((e) => e.uuid === PAI);
    Object.assign(empresa, { plano: 'pro', acesso_ate: '2026-12-01T00:00:00Z' });
    const { segredo, token } = await ativar(QUEM.dani());
    expect((await acc({ type: 'mfaDesativar', senha: SENHA, codigo: codigo(segredo) }, token)).status).toBe(200);
  });
});

describe('mfaResetUsuario', () => {
  const reset = (token, id, clienteUuid) =>
    acc({ type: 'mfaResetUsuario', id, ...(clienteUuid ? { clienteUuid } : {}) }, token);

  it('Admin desliga a de um usuário da própria empresa: sessões caem, evento e e-mail com quem desligou', async () => {
    const { token } = await ativar(QUEM.beto());
    expect(await reset(QUEM.ana(), BETO)).toMatchObject({
      status: 200,
      body: { message: 'Verificação em duas etapas de Beto desligada.' },
    });
    expect((await acc({ type: 'me' }, token)).status).toBe(401);
    expect((await entrar('beto@pai.example')).body.token).toBeTruthy();
    expect(tipos(BETO)).toContain('mfa_desativada_admin');
    expect(emails[0]).toMatchObject({
      to: 'beto@pai.example',
      subject: 'Sua verificação em duas etapas foi desligada',
    });
    expect(emails[0].text).toContain('Ana desligou');
    expect(await reset(QUEM.ana(), BETO)).toMatchObject({ status: 409, body: { code: 'mfa_inativa' } });
  });

  it('na própria empresa, nem o proprietário nem a si mesmo (também no cliente)', async () => {
    await ativar(QUEM.pai());
    const { token: ana } = await ativar(QUEM.ana());
    expect(await reset(ana, PAI)).toMatchObject({ status: 400, body: { code: 'dono_imutavel' } });
    expect((await reset(ana, PAI)).body.message).toContain('Fale com o suporte');
    expect(await reset(ana, ANA)).toMatchObject({ status: 400, body: { code: 'mfa_a_si' } });
    expect(u(PAI).mfa_ativado_em).toBeTruthy();
    expect(u(ANA).mfa_ativado_em).toBeTruthy();
    const { token: filha } = await ativar(QUEM.filha());
    expect((await reset(filha, FILHA)).status).toBe(400);
  });

  it('Admin da Administradora desliga a do proprietário do cliente dela; de outra = 404', async () => {
    await ativar(QUEM.filha());
    expect((await reset(QUEM.ana(), FILHA, FILHA)).status).toBe(200);
    expect(u(FILHA).mfa_ativado_em).toBeNull();
    expect((await reset(QUEM.ana(), FILHA_B, FILHA_B)).status).toBe(404);
    // Usuário fora da empresa alvo, e cliente mandando clienteUuid.
    expect((await reset(QUEM.ana(), DANI)).status).toBe(404);
    const filha = tokenDe(EMPRESAS.filha, { sessao_versao: u(FILHA).sessao_versao });
    expect((await reset(filha, DANI, FILHA)).status).toBe(404);
  });

  it('Analista = 403', async () => {
    expect(await reset(QUEM.beto(), ANA)).toMatchObject({ status: 403, body: { code: 'perfil' } });
    expect((await reset(QUEM.dani(), FILHA)).status).toBe(403);
  });
});
