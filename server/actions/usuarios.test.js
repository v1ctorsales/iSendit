/*
 * Usuários por empresa (migration 012): sessão por usuário, perfis Admin/Analista, gestão de acessos (da própria empresa
 * e dos clientes pela Administradora), convite e senha por usuário, nome na conversa e avisos por usuário.
 * Supabase falso em memória (as funções da 012 em JS em server/test/fake-supabase.js), sem e-mail real.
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
  enviarEmails: vi.fn(async (lista) => {
    if (falhar.email) throw Object.assign(new Error('falhou'), { code: 'rede' });
    for (const msg of lista) emails.push(msg);
    return { ids: lista.map(() => 'falso-id') };
  }),
  enviarEmail: vi.fn(async (msg) => {
    if (falhar.email) throw Object.assign(new Error('falhou'), { code: 'rede' });
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { assinarConvite, assinarReset } from '../auth.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia } from '../cripto.js';
import { perfisDaAcao } from '../http.js';
import { inventariosDeRegra } from '../test/inventario-regra.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import account from '../../api/account.js';
import interfaces from '../../api/interfaces.js';
import localidades from '../../api/localidades.js';
import objetos from '../../api/objetos.js';
import tasks from '../../api/tasks.js';
import { accountActions } from './account.js';
import { interfacesActions, localidadesActions, objetosActions } from './rede.js';
import { tasksActions } from './tasks.js';
import { LIMITE_USUARIOS } from './usuarios.js';

const db = () => banco.atual;
const SENHA = 'senha-forte';
const HASH = bcrypt.hashSync(SENHA, 4);

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000b2'; // analista ativo da Pai A
const CARLA = 'aaaaaaaa-3333-4000-8000-0000000000c3'; // analista pendente da Pai A
const DANI = 'aaaaaaaa-4444-4000-8000-0000000000d4'; // analista ativa da Filha A

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai.example', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: PAI_B, nome: 'MSP B', email: 'b@pai.example', destinataria: true, empresaPai_uuid: null },
  filhaA: {
    id: 3,
    uuid: FILHA_A,
    nome: 'Cliente A',
    email: 'a@filha.example',
    destinataria: false,
    empresaPai_uuid: PAI_A,
  },
  filhaB: {
    id: 4,
    uuid: FILHA_B,
    nome: 'Cliente B',
    email: 'b@filha.example',
    destinataria: false,
    empresaPai_uuid: PAI_B,
  },
};

const tk = {
  paiA: tokenDe(EMPRESAS.paiA),
  paiB: tokenDe(EMPRESAS.paiB),
  filhaA: tokenDe(EMPRESAS.filhaA),
  filhaB: tokenDe(EMPRESAS.filhaB),
  beto: tokenDe(EMPRESAS.paiA, { id: BETO, perfil: 'analista' }),
  dani: tokenDe(EMPRESAS.filhaA, { id: DANI, perfil: 'analista' }),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: HASH, isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas).map((u) => (u.id === PAI_A ? { ...u, nome: 'Ana Dona' } : u)),
      usuario({ id: BETO, empresa: PAI_A, email: 'beto@pai.example', senha: HASH, nome: 'Beto' }),
      usuario({
        id: CARLA,
        empresa: PAI_A,
        email: 'carla@pai.example',
        senha: HASH,
        nome: 'Carla',
        convite_pendente: true,
        convite_enviado_em: '2026-12-05T11:00:00Z',
      }),
      usuario({ id: DANI, empresa: FILHA_A, email: 'dani@filha.example', senha: HASH, nome: 'Dani' }),
    ],
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    // T0 fase 2: a regra só com o que existe no inventário (port1, all, HTTPS e SSH nas duas MATRIZ).
    ...inventariosDeRegra([PAI_A, 'MATRIZ'], [PAI_B, 'MATRIZ']),
    tasks: [
      {
        id: 1,
        numero: 1,
        created_at: '2026-12-01T00:00:00Z',
        nome: 'T-1',
        type: 'regrafw',
        status: 'aberto',
        localidade: 'MATRIZ',
        empresa_origem: 'Cliente A',
        empresa_destino: 'MSP A',
        empresa_origem_uuid: FILHA_A,
        empresa_destino_uuid: PAI_A,
        // 015: o status só muda com responsável (o proprietário da Administradora).
        responsavel_usuario: PAI_A,
      },
    ],
  });
  esquecerConferencia();
  emails.length = 0;
  falhar.email = false;
});
afterEach(() => vi.useRealTimers());

const acc = (body, token) => chamar(account, { body, token });
const t = (body, token) => chamar(tasks, { body, token });
const u = (id) =>
  db()
    .linhas('usuarios')
    .find((x) => x.id === id);
const linkDo = (email) => decodeURIComponent(email.text.match(/\/convite\?token=([^\s]+)/)[1]);
const novoUsuario = {
  type: 'createUsuario',
  nome: 'Edu',
  email: ' Edu@Pai.example ',
  perfil: 'analista',
  idioma: 'en',
};

/* ------------------------------------------------------------------ */
/* Perfis: a tabela de todas as ações                                  */
/* ------------------------------------------------------------------ */

describe('perfis por ação', () => {
  // Ações autenticadas que o Analista pode chamar; todo o resto autenticado é só de Admin (padrão).
  const ANALISTA = {
    tasks: [
      'list',
      'get',
      'mensagens',
      'enviarMensagem',
      'marcarLida',
      'updateStatus',
      'createRegra',
      'createObjeto',
      'createVpn',
      'verificarNome',
      'conversarIa',
      'salvarApelidoIa',
      'listarApelidosIa',
      'excluirApelidoIa',
    ],
    localidades: ['list', 'inventarioStatus'],
    interfaces: ['list'],
    objetos: ['list'],
    account: [
      'me',
      'updatePreferencias',
      'updateMeusDados',
      'changePassword',
      'encerrarOutrasSessoes',
      'atividadeSeguranca',
      'mfaIniciar',
      'mfaConfirmar',
      'mfaDesativar',
      'mfaNovosCodigos',
    ],
  };
  // Exceções por papel (014): o cliente só muda status com o perfil Admin; na Administradora, Admin e Analista.
  const POR_PAPEL = {
    'tasks.updateStatus': { pai: ['admin', 'analista'], filha: ['admin'] },
    // 015: responsável pelo chamado.
    'tasks.responsaveis': { pai: ['admin', 'analista'], filha: ['admin'] },
    'tasks.setResponsavel': { pai: ['admin', 'analista'], filha: ['admin'] },
  };
  // 013: ações que funcionam com a conta da Administradora expirada (todas as outras = 403 conta_inativa).
  const CONTA_INATIVA = {
    account: [
      'me',
      'updatePreferencias',
      'updateMeusDados',
      'changePassword',
      'encerrarOutrasSessoes',
      'atividadeSeguranca',
      'mfaIniciar',
      'mfaConfirmar',
      'mfaDesativar',
      'mfaNovosCodigos',
    ],
  };
  const ENDPOINTS = {
    account: accountActions,
    tasks: tasksActions,
    localidades: localidadesActions,
    interfaces: interfacesActions,
    objetos: objetosActions,
  };

  it('cada ação autenticada dos 5 endpoints tem os perfis esperados e diz se funciona com a conta inativa', () => {
    const real = {};
    const esperado = {};
    for (const [endpoint, acoes] of Object.entries(ENDPOINTS)) {
      for (const [type, acao] of Object.entries(acoes)) {
        if (acao.auth === false) continue;
        const nome = `${endpoint}.${type}`;
        const papeis = acao.papeis ?? ['pai', 'filha'];
        real[nome] = {
          perfis: Object.fromEntries(papeis.map((papel) => [papel, [...perfisDaAcao(acao, papel)].sort()])),
          contaInativa: acao.contaInativa === true,
        };
        const padrao = ANALISTA[endpoint].includes(type) ? ['admin', 'analista'] : ['admin'];
        esperado[nome] = {
          perfis: Object.fromEntries(papeis.map((papel) => [papel, POR_PAPEL[nome]?.[papel] ?? padrao])),
          contaInativa: (CONTA_INATIVA[endpoint] ?? []).includes(type),
        };
      }
    }
    expect(real).toEqual(esperado);
    // A lista do Analista não tem nome de ação que não existe.
    for (const [endpoint, tipos] of Object.entries(ANALISTA)) {
      for (const type of tipos) expect(ENDPOINTS[endpoint]).toHaveProperty(type);
    }
  });

  it('Analista: 403 perfil nas ações de admin, sem mudar nada; 200 nas permitidas', async () => {
    const antes = JSON.stringify(db().tabelas);
    const negadas = [
      [localidades, { type: 'create', nome: 'X', filha: FILHA_A }],
      [interfaces, { type: 'create', localidade: 'MATRIZ', nome: 'port9' }],
      [tasks, { type: 'delete', taskId: 1 }],
      [account, { type: 'listClientes' }],
      [account, { type: 'listUsuarios' }],
      [account, { type: 'createUsuario', ...novoUsuario }],
    ];
    for (const [handler, body] of negadas) {
      expect(await chamar(handler, { body, token: tk.beto })).toMatchObject({ status: 403, body: { code: 'perfil' } });
    }
    expect(JSON.stringify(db().tabelas)).toBe(antes);

    expect((await t({ type: 'list' }, tk.beto)).status).toBe(200);
    expect((await chamar(objetos, { body: { type: 'list', localidade: 'MATRIZ' }, token: tk.beto })).status).toBe(200);
    expect((await t({ type: 'updateStatus', taskId: 1, status: 'em_andamento' }, tk.beto)).status).toBe(200);
  });

  it('Analista do cliente abre chamado (createRegra) com o próprio e-mail como autor', async () => {
    const r = await t(
      {
        type: 'createRegra',
        nomeRegra: 'R1',
        porta: 'HTTPS',
        interfaceOrigem: 'port1',
        interfaceDestino: 'any',
        objetoorigem: 'all',
        objetodestino: 'all',
        action: 'accept',
        localidade: 'MATRIZ',
      },
      tk.dani
    );
    expect(r.status).toBe(200);
    const nova = claro('tasks', db().linhas('tasks').at(-1));
    expect(nova).toMatchObject({ autor: 'dani@filha.example', autor_usuario: DANI, autor_nome: 'Dani' });
    const get = await t({ type: 'get', taskId: nova.id }, tk.paiA);
    expect(get.body.task.autorNome).toBe('Dani');
  });
});

/* ------------------------------------------------------------------ */
/* Sessão                                                              */
/* ------------------------------------------------------------------ */

describe('login e sessão por usuário', () => {
  it('login de um usuário: token com usr, perfil e versão; resposta com usuario', async () => {
    const r = await acc({ type: 'login', username: ' BETO@pai.example ', password: SENHA });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      uuid: PAI_A,
      destinataria: true,
      nome: 'MSP A',
      usuario: { id: BETO, nome: 'Beto', perfil: 'analista', dono: false },
    });
    expect(jwt.decode(r.body.token)).toMatchObject({ sub: PAI_A, usr: BETO, perfil: 'analista', v: 1, papel: 'pai' });
    expect(u(BETO).ultimo_acesso_em).toBe('2026-12-05T12:00:00.000Z');
  });

  it('usuário pendente = 401 genérico, mesmo com a senha certa', async () => {
    const r = await acc({ type: 'login', username: 'carla@pai.example', password: SENHA });
    expect(r).toMatchObject({ status: 401, body: { code: 'login_invalido' } });
  });

  it('token da fase anterior (sem usr) = 401 em qualquer ação', async () => {
    const antigo = jwt.sign({ sub: PAI_A, papel: 'pai', pai: null, purpose: 'session' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
    expect(await acc({ type: 'me' }, antigo)).toMatchObject({ status: 401 });
    expect((await t({ type: 'list' }, antigo)).status).toBe(401);
  });

  it('perfil trocado no banco vale na próxima requisição', async () => {
    u(BETO).perfil = 'admin';
    expect((await acc({ type: 'listUsuarios' }, tk.beto)).status).toBe(200);
  });

  it('me devolve a empresa e o usuário (preferências pessoais)', async () => {
    u(BETO).email_tarefas = false;
    const r = await acc({ type: 'me' }, tk.beto);
    expect(r.body).toMatchObject({
      uuid: PAI_A,
      nome: 'MSP A',
      usuario: {
        id: BETO,
        nome: 'Beto',
        email: 'beto@pai.example',
        perfil: 'analista',
        dono: false,
        emailMensagens: true,
        emailTarefas: false,
      },
    });
  });

  it('updatePreferencias: emailTarefas só no usuário da sessão', async () => {
    const r = await acc({ type: 'updatePreferencias', emailTarefas: false, id: PAI_A }, tk.beto);
    expect(r).toMatchObject({ status: 200, body: { emailTarefas: false } });
    expect(u(BETO).email_tarefas).toBe(false);
    expect(u(PAI_A).email_tarefas).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* Gestão de acessos                                                   */
/* ------------------------------------------------------------------ */

describe('listUsuarios', () => {
  it('proprietário primeiro, depois por nome; status; você; nada de senha', async () => {
    const r = await acc({ type: 'listUsuarios' }, tk.paiA);
    expect(r.body.map((x) => [x.nome, x.perfil, x.dono, x.status, x.voce])).toEqual([
      ['Ana Dona', 'admin', true, 'ativo', true],
      ['Beto', 'analista', false, 'ativo', false],
      ['Carla', 'analista', false, 'pendente', false],
    ]);
    expect(r.body[1].email).toBe('beto@pai.example');
    expect(JSON.stringify(r.body)).not.toContain('senha');
  });

  it('Administradora vê os usuários do cliente dela (clienteUuid); de outra = 404; cliente com clienteUuid = 404', async () => {
    const r = await acc({ type: 'listUsuarios', clienteUuid: FILHA_A }, tk.paiA);
    expect(r.body.map((x) => x.email)).toEqual(['a@filha.example', 'dani@filha.example']);
    expect((await acc({ type: 'listUsuarios', clienteUuid: FILHA_B }, tk.paiA)).status).toBe(404);
    expect((await acc({ type: 'listUsuarios', clienteUuid: PAI_B }, tk.paiA)).status).toBe(404);
    expect((await acc({ type: 'listUsuarios', clienteUuid: FILHA_A }, tk.filhaA)).status).toBe(404);
    // O cliente vê os próprios, sem clienteUuid.
    expect((await acc({ type: 'listUsuarios' }, tk.filhaA)).body).toHaveLength(2);
  });
});

describe('createUsuario', () => {
  it('cria pendente com e-mail cifrado e hash, manda o convite (replyTo = quem convidou)', async () => {
    const r = await acc(novoUsuario, tk.paiA);
    expect(r).toMatchObject({
      status: 200,
      body: {
        usuario: { nome: 'Edu', email: 'edu@pai.example', perfil: 'analista', status: 'pendente', dono: false },
        convite: { enviado: true },
      },
    });
    const linha = u(r.body.usuario.id);
    expect(linha.email).toMatch(/^enc:v1:/);
    expect(claro('usuarios', linha)).toMatchObject({
      email: 'edu@pai.example',
      empresa_uuid: PAI_A,
      convidado_por: PAI_A,
      convite_pendente: true,
      idioma: 'en',
    });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'edu@pai.example', replyTo: 'a@pai.example', tipo: 'convite_usuario' });
    expect(emails[0].text).toContain('/convite?token=');
    expect(textoPuroNoBanco(db(), { ignorar: { tasks: [1] } })).toEqual([]);
  });

  it('Administradora cria usuário no cliente; o convite diz a empresa do cliente', async () => {
    const r = await acc({ ...novoUsuario, clienteUuid: FILHA_A, perfil: 'admin' }, tk.paiA);
    expect(r.status).toBe(200);
    expect(u(r.body.usuario.id)).toMatchObject({ empresa_uuid: FILHA_A, perfil: 'admin', dono: false });
    const v = await acc({ type: 'validateConvite', token: linkDo(emails[0]) });
    expect(v.body).toMatchObject({
      valid: true,
      empresa: 'Cliente A',
      convidadoPor: 'Ana Dona',
      perfil: 'admin',
      precisaNome: false,
    });
  });

  it('e-mail em uso (usuário, empresa sem usuário, maiúsculas) = 409 e nada criado', async () => {
    const antes = db().linhas('usuarios').length;
    for (const email of ['BETO@pai.example', 'a@filha.example']) {
      expect(await acc({ ...novoUsuario, email }, tk.paiA)).toMatchObject({
        status: 409,
        body: { code: 'email_em_uso' },
      });
    }
    expect(db().linhas('usuarios')).toHaveLength(antes);
    expect(emails).toHaveLength(0);
  });

  it(`${LIMITE_USUARIOS} usuários por empresa: o próximo = 422 limite_usuarios`, async () => {
    for (
      let i = db()
        .linhas('usuarios')
        .filter((x) => x.empresa_uuid === PAI_A).length;
      i < LIMITE_USUARIOS;
      i++
    ) {
      db()
        .linhas('usuarios')
        .push(
          usuario({
            id: `aaaaaaaa-9999-4000-8000-${String(i).padStart(12, '0')}`,
            empresa: PAI_A,
            email: `u${i}@x.example`,
            senha: HASH,
          })
        );
    }
    expect(await acc(novoUsuario, tk.paiA)).toMatchObject({ status: 422, body: { code: 'limite_usuarios' } });
  });

  it('limite de convites por hora soma a Administradora e os clientes dela', async () => {
    for (let i = 0; i < 29; i++) {
      db()
        .linhas('usuarios')
        .push(
          usuario({
            id: `aaaaaaaa-8888-4000-8000-${String(i).padStart(12, '0')}`,
            empresa: i % 2 ? PAI_A : FILHA_A,
            email: `p${i}@x.example`,
            senha: HASH,
            convite_pendente: true,
            convite_enviado_em: '2026-12-05T11:30:00Z',
          })
        );
    }
    // 29 + Carla (11:00) = 30 na última hora.
    expect(await acc(novoUsuario, tk.paiA)).toMatchObject({ status: 429, body: { code: 'limite_convites' } });
    expect(await acc({ ...novoUsuario, clienteUuid: FILHA_A }, tk.paiA)).toMatchObject({ status: 429 });
    // A outra Administradora não conta.
    expect((await acc({ ...novoUsuario, email: 'x@b.example' }, tk.paiB)).status).toBe(200);
  });

  it('Resend falhando: o usuário fica criado, convite não enviado', async () => {
    falhar.email = true;
    const r = await acc(novoUsuario, tk.paiA);
    expect(r).toMatchObject({ status: 200, body: { convite: { enviado: false }, usuario: { status: 'nao_enviado' } } });
  });

  it('validação: nome, e-mail, perfil e idioma', async () => {
    for (const extra of [{ nome: '' }, { email: 'x' }, { perfil: 'dono' }, { idioma: 'fr' }, { nome: 'a\nb' }]) {
      expect(await acc({ ...novoUsuario, ...extra }, tk.paiA)).toMatchObject({
        status: 400,
        body: { code: 'validacao' },
      });
    }
  });
});

describe('updateUsuario', () => {
  it('troca perfil e nome de outro usuário', async () => {
    const r = await acc({ type: 'updateUsuario', id: BETO, perfil: 'admin', nome: 'Roberto' }, tk.paiA);
    expect(r).toMatchObject({ status: 200, body: { usuario: { id: BETO, perfil: 'admin', nome: 'Roberto' } } });
    expect(u(BETO)).toMatchObject({ perfil: 'admin', nome: 'Roberto' });
  });

  it('proprietário: perfil imutável (dono_imutavel); próprio perfil = proprio_perfil', async () => {
    u(BETO).perfil = 'admin';
    expect((await acc({ type: 'updateUsuario', id: PAI_A, perfil: 'analista' }, tk.beto)).body.code).toBe(
      'dono_imutavel'
    );
    expect((await acc({ type: 'updateUsuario', id: BETO, perfil: 'analista' }, tk.beto)).body.code).toBe(
      'proprio_perfil'
    );
    expect(u(PAI_A).perfil).toBe('admin');
    // O nome do proprietário pode mudar.
    expect((await acc({ type: 'updateUsuario', id: PAI_A, nome: 'Ana' }, tk.beto)).status).toBe(200);
  });

  it('usuário de outra empresa = 404 e nada muda; nada para alterar = 400', async () => {
    expect((await acc({ type: 'updateUsuario', id: DANI, perfil: 'admin' }, tk.paiA)).status).toBe(404);
    expect((await acc({ type: 'updateUsuario', id: BETO, perfil: 'admin' }, tk.paiB)).status).toBe(404);
    expect(u(DANI).perfil).toBe('analista');
    expect(u(BETO).perfil).toBe('analista');
    expect((await acc({ type: 'updateUsuario', id: BETO }, tk.paiA)).body.code).toBe('validacao');
    // Pelo cliente (clienteUuid) vale.
    expect(
      (await acc({ type: 'updateUsuario', id: DANI, perfil: 'admin', clienteUuid: FILHA_A }, tk.paiA)).status
    ).toBe(200);
  });
});

describe('resendConviteUsuario', () => {
  it('antes de 60 s = 429; depois reenvia e o link anterior morre', async () => {
    const r1 = await acc({ ...novoUsuario }, tk.paiA);
    const id = r1.body.usuario.id;
    const antigo = linkDo(emails[0]);
    expect(await acc({ type: 'resendConviteUsuario', id }, tk.paiA)).toMatchObject({
      status: 429,
      body: { code: 'aguarde_reenvio' },
    });
    vi.setSystemTime(new Date('2026-12-05T12:01:01Z'));
    expect((await acc({ type: 'resendConviteUsuario', id }, tk.paiA)).body.convite.enviado).toBe(true);
    expect((await acc({ type: 'validateConvite', token: antigo })).body.valid).toBe(false);
    expect((await acc({ type: 'validateConvite', token: linkDo(emails[1]) })).body.valid).toBe(true);
  });

  it('usuário ativo = 400 ja_ativo; de outra empresa = 404', async () => {
    expect((await acc({ type: 'resendConviteUsuario', id: BETO }, tk.paiA)).body.code).toBe('ja_ativo');
    expect((await acc({ type: 'resendConviteUsuario', id: CARLA }, tk.paiB)).status).toBe(404);
  });
});

describe('deleteUsuario', () => {
  it('remove o acesso: a sessão dele cai e as mensagens dele ficam com o nome', async () => {
    await t({ type: 'enviarMensagem', taskId: 1, texto: 'olá' }, tk.beto);
    const r = await acc({ type: 'deleteUsuario', id: BETO }, tk.paiA);
    expect(r).toMatchObject({ status: 200, body: { message: 'Acesso de Beto removido.' } });
    expect(u(BETO)).toBeUndefined();
    expect(await acc({ type: 'me' }, tk.beto)).toMatchObject({ status: 401, body: { code: 'sessao_invalida' } });
    const [evento] = db().linhas('tarefa_mensagens');
    expect(evento).toMatchObject({ autor_usuario: null, autor_nome: 'Beto' });
    const conversa = await t({ type: 'mensagens', taskId: 1 }, tk.filhaA);
    expect(conversa.body.eventos[0]).toMatchObject({ autorNome: 'Beto', meu: false, meuUsuario: false });
  });

  it('proprietário = dono_imutavel; a si mesmo = remover_a_si; de outra empresa = 404', async () => {
    u(BETO).perfil = 'admin';
    expect((await acc({ type: 'deleteUsuario', id: PAI_A }, tk.beto)).body.code).toBe('dono_imutavel');
    expect((await acc({ type: 'deleteUsuario', id: BETO }, tk.beto)).body.code).toBe('remover_a_si');
    expect((await acc({ type: 'deleteUsuario', id: DANI }, tk.paiA)).status).toBe(404);
    expect(db().linhas('usuarios')).toHaveLength(7);
  });
});

/* ------------------------------------------------------------------ */
/* Os próprios dados                                                   */
/* ------------------------------------------------------------------ */

describe('updateMeusDados e changePassword', () => {
  it('Analista troca o próprio nome (e só o dele)', async () => {
    const r = await acc({ type: 'updateMeusDados', nome: ' Roberto ', id: PAI_A }, tk.beto);
    expect(r).toMatchObject({ status: 200, body: { usuario: { id: BETO, nome: 'Roberto' } } });
    expect(u(PAI_A).nome).toBe('Ana Dona');
  });

  it('troca a senha: senha atual errada = 400 (não desloga); certa = token novo, as outras sessões caem', async () => {
    const errada = await acc({ type: 'changePassword', senhaAtual: 'errada', novaSenha: 'outra-senha' }, tk.beto);
    expect(errada).toMatchObject({ status: 400, body: { code: 'senha_atual_incorreta' } });
    expect(u(BETO).senha).toBe(HASH);

    const r = await acc({ type: 'changePassword', senhaAtual: SENHA, novaSenha: 'outra-senha' }, tk.beto);
    expect(r.status).toBe(200);
    expect(jwt.decode(r.body.token)).toMatchObject({ usr: BETO, v: 2 });
    expect(bcrypt.compareSync('outra-senha', u(BETO).senha)).toBe(true);
    expect((await acc({ type: 'me' }, tk.beto)).status).toBe(401);
    expect((await acc({ type: 'me' }, r.body.token)).status).toBe(200);
  });
});

/* ------------------------------------------------------------------ */
/* Convite e reset por usuário                                         */
/* ------------------------------------------------------------------ */

describe('convite e reset por usuário', () => {
  it('aceitar o convite do usuário entra com a sessão dele (perfil), sem tocar na empresa', async () => {
    const r1 = await acc(novoUsuario, tk.paiA);
    const id = r1.body.usuario.id;
    const r = await acc({ type: 'acceptConvite', token: linkDo(emails[0]), newPassword: 'minha-senha' });
    expect(r).toMatchObject({ status: 200, body: { uuid: PAI_A, usuario: { id, nome: 'Edu', perfil: 'analista' } } });
    expect(u(id).convite_pendente).toBe(false);
    expect(bcrypt.compareSync('minha-senha', db().linhas('empresas')[0].senha)).toBe(false);
    expect((await acc({ type: 'login', username: 'edu@pai.example', password: 'minha-senha' })).status).toBe(200);
  });

  it('esqueci a senha de um usuário pendente reenvia o convite dele; de um ativo, o reset dele', async () => {
    vi.setSystemTime(new Date('2026-12-05T12:05:00Z'));
    await acc({ type: 'forgotPassword', email: 'CARLA@pai.example' });
    expect(emails[0]).toMatchObject({ to: 'carla@pai.example', tipo: 'convite_usuario' });
    await acc({ type: 'forgotPassword', email: 'beto@pai.example' });
    expect(emails[1]).toMatchObject({ to: 'beto@pai.example', tipo: 'reset_senha' });
    const token = decodeURIComponent(emails[1].text.match(/token=([^\s]+)/)[1]);
    expect(jwt.decode(token).sub).toBe(BETO);
    expect((await acc({ type: 'setNewPassword', token, newPassword: 'nova-senha' })).status).toBe(200);
    expect(bcrypt.compareSync('nova-senha', u(BETO).senha)).toBe(true);
    // A senha do proprietário não mudou; a sessão antiga do Beto caiu (versão).
    expect(u(PAI_A).senha).toBe(HASH);
    expect((await acc({ type: 'me' }, tk.beto)).status).toBe(401);
  });

  it('convite sem nome (proprietário migrado) pede o nome', async () => {
    u(FILHA_B).convite_pendente = true;
    const token = assinarConvite({ uuid: FILHA_B, senhaHash: u(FILHA_B).senha });
    expect((await acc({ type: 'validateConvite', token })).body).toMatchObject({ valid: true, precisaNome: true });
    expect((await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha' })).status).toBe(400);
    expect((await acc({ type: 'acceptConvite', token, newPassword: 'minha-senha', nome: 'Bia' })).status).toBe(200);
  });

  it('reset de um usuário não vale para outro', async () => {
    const token = assinarReset({ uuid: BETO, senhaHash: HASH });
    expect((await acc({ type: 'validateResetToken', token })).body.valid).toBe(true);
    const outro = assinarReset({ uuid: CARLA, senhaHash: HASH });
    // Mesmo hash de senha, mas o token só troca a senha do usuário dele.
    await acc({ type: 'setNewPassword', token: outro, newPassword: 'nova-senha' });
    expect(u(BETO).senha).toBe(HASH);
  });
});

/* ------------------------------------------------------------------ */
/* Conversa e avisos por usuário                                       */
/* ------------------------------------------------------------------ */

describe('nome na conversa e avisos por usuário', () => {
  it('mensagem e mudança de status gravam quem fez; meuUsuario só para a própria pessoa', async () => {
    await t({ type: 'enviarMensagem', taskId: 1, texto: 'olá' }, tk.beto);
    await t({ type: 'updateStatus', taskId: 1, status: 'em_andamento', comentario: 'vendo' }, tk.paiA);
    const doBeto = (await t({ type: 'mensagens', taskId: 1 }, tk.beto)).body.eventos;
    expect(doBeto.map((e) => [e.tipo, e.autorNome, e.meu, e.meuUsuario])).toEqual([
      ['mensagem', 'Beto', true, true],
      ['status', 'Ana Dona', true, false],
    ]);
    const doCliente = (await t({ type: 'mensagens', taskId: 1 }, tk.filhaA)).body.eventos;
    expect(doCliente.every((e) => e.meu === false && e.meuUsuario === false)).toBe(true);
    expect(JSON.stringify(doCliente)).not.toContain(BETO);
  });

  it('mensagem do cliente avisa cada usuário ativo da Administradora com o aviso ligado (lote)', async () => {
    u(BETO).idioma = 'en';
    await t({ type: 'enviarMensagem', taskId: 1, texto: 'segredo' }, tk.dani);
    expect(emails.map((e) => e.to).sort()).toEqual(['a@pai.example', 'beto@pai.example']);
    expect(emails.find((e) => e.to === 'beto@pai.example').subject).toMatch(/^New message/);
    expect(JSON.stringify(emails)).not.toContain('segredo');
  });

  it('quem desligou não recebe; o autor nunca recebe o próprio aviso', async () => {
    u(BETO).email_mensagens = false;
    await t({ type: 'enviarMensagem', taskId: 1, texto: 'oi' }, tk.filhaA);
    expect(emails.map((e) => e.to)).toEqual(['a@pai.example']);
    emails.length = 0;
    // Administradora responde: avisa os usuários do cliente, menos o autor (outra empresa) e pendentes.
    vi.setSystemTime(new Date('2026-12-05T12:30:00Z'));
    await t({ type: 'enviarMensagem', taskId: 1, texto: 'resposta' }, tk.paiA);
    expect(emails.map((e) => e.to).sort()).toEqual(['a@filha.example', 'dani@filha.example']);
  });

  it('chamado novo: cada usuário da Administradora com email_tarefas, no idioma de cada um', async () => {
    u(BETO).idioma = 'en';
    u(PAI_A).email_tarefas = false;
    await t(
      { type: 'createObjeto', formType: 'fqdn', nomeObj: 'SITE', fqdn: 'x.example', localidade: 'MATRIZ' },
      tk.dani
    );
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'beto@pai.example', tipo: 'nova_tarefa' });
    expect(emails[0].subject).toMatch(/New FQDN request/);
  });
});
