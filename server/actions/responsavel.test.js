/*
 * Responsável pelo chamado (migration 015): `tasks.responsaveis`, `tasks.setResponsavel` (definir_responsavel_chamado),
 * `responsavel` em list/get, filtro e contagens, evento na linha do tempo, rebaixar/remover usuário e o e-mail.
 * Supabase falso em memória, sem e-mail real.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails } = vi.hoisted(() => ({ banco: { atual: null }, emails: [] }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmails: vi.fn(async (lista) => {
    const { enviarEmail } = await import('../mailer.js');
    const ids = [];
    for (const msg of lista) ids.push((await enviarEmail(msg)).id);
    return { ids };
  }),
  enviarEmail: vi.fn(async (msg) => {
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import account from '../../api/account.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_A2 = 'aaaaaaaa-2222-4000-8000-0000000000a2';
const ANA = 'aaaaaaaa-0000-4000-8000-0000000000b1'; // Analista da Administradora A (idioma en)
const BRUNO = 'aaaaaaaa-0000-4000-8000-0000000000b2'; // Administradora A, convite pendente
const BETO = 'bbbbbbbb-0000-4000-8000-0000000000b3'; // Administradora B
const CARLA = 'aaaaaaaa-1111-4000-8000-0000000000c1'; // Admin do cliente A
const DAVI = 'aaaaaaaa-1111-4000-8000-0000000000c2'; // Analista do cliente A
const ELISA = 'aaaaaaaa-1111-4000-8000-0000000000c3'; // Admin do cliente A, convite pendente

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: PAI_B, nome: 'MSP B', email: 'b@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
  filhaA2: {
    id: 4,
    uuid: FILHA_A2,
    nome: 'Cliente A2',
    email: 'a2@filha',
    destinataria: false,
    empresaPai_uuid: PAI_A,
  },
};
const empresasDoBanco = () =>
  Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));

const token = {
  pai: tokenDe(EMPRESAS.paiA), // proprietário (Admin), sem nome
  ana: tokenDe(EMPRESAS.paiA, { id: ANA, perfil: 'analista' }),
  carla: tokenDe(EMPRESAS.filhaA, { id: CARLA, perfil: 'admin' }),
  davi: tokenDe(EMPRESAS.filhaA, { id: DAVI, perfil: 'analista' }),
  filhaA: tokenDe(EMPRESAS.filhaA), // proprietário do cliente A (Admin)
  filhaA2: tokenDe(EMPRESAS.filhaA2),
};

const tarefa = (id, extra) => ({
  id,
  numero: id,
  created_at: `2026-01-0${id}`,
  nome: `T-${id}`,
  type: 'regrafw',
  status: 'aberto',
  localidade: 'MATRIZ',
  empresa_origem: 'Cliente A',
  empresa_destino: 'MSP A',
  empresa_origem_uuid: FILHA_A,
  empresa_destino_uuid: PAI_A,
  ...extra,
});

beforeEach(() => {
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas: empresasDoBanco(),
    usuarios: [
      ...proprietariosDe(empresasDoBanco()),
      usuario({ id: ANA, empresa: PAI_A, email: 'ana@pai', senha: 'x', nome: 'Ana', idioma: 'en' }),
      usuario({ id: BRUNO, empresa: PAI_A, email: 'bruno@pai', senha: 'x', nome: 'Bruno', convite_pendente: true }),
      usuario({ id: BETO, empresa: PAI_B, email: 'beto@pai', senha: 'x', perfil: 'admin', nome: 'Beto' }),
      usuario({ id: CARLA, empresa: FILHA_A, email: 'carla@filha', senha: 'x', perfil: 'admin', nome: 'Carla' }),
      usuario({ id: DAVI, empresa: FILHA_A, email: 'davi@filha', senha: 'x', nome: 'Davi' }),
      usuario({
        id: ELISA,
        empresa: FILHA_A,
        email: 'elisa@filha',
        senha: 'x',
        perfil: 'admin',
        nome: 'Elisa',
        convite_pendente: true,
      }),
    ],
    localidades: [{ id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A }],
    tasks: [
      tarefa(1),
      tarefa(2),
      tarefa(3, { empresa_origem: 'Cliente A2', empresa_origem_uuid: FILHA_A2 }),
      tarefa(4, { empresa_destino: 'MSP B', empresa_destino_uuid: PAI_B, empresa_origem_uuid: FILHA_A2 }),
    ],
  });
  esquecerConferencia();
  emails.length = 0;
});

const t = (body, tk) => chamar(tasks, { body, token: tk });
const definir = (taskId, responsavelId, tk) => t({ type: 'setResponsavel', taskId, responsavelId }, tk);
const linhaTarefa = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const eventos = (id) =>
  db()
    .linhas('tarefa_mensagens')
    .filter((m) => m.tarefa_id === id);

describe('setResponsavel pela Administradora', () => {
  it.each([
    ['Admin', 'pai'],
    ['Analista', 'ana'],
  ])('%s escolhe um usuário ativo da Administradora: ok, com evento', async (_, quem) => {
    const r = await definir(1, ANA, token[quem]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      mudou: true,
      responsavel: { id: ANA, nome: 'Ana', lado: 'administradora', voce: quem === 'ana' },
      evento: { tipo: 'responsavel', autorPapel: 'pai', responsavelNome: 'Ana', texto: null },
      message: 'Responsável alterado.',
    });
    expect(linhaTarefa(1).responsavel_usuario).toBe(ANA);
    expect(eventos(1)).toHaveLength(1);
    expect(eventos(1)[0]).toMatchObject({ tipo: 'responsavel', responsavel_nome: 'Ana', autor_uuid: PAI_A });
    // Evento, não mensagem: a conversa não fica "nova" para ninguém.
    expect(linhaTarefa(1).ultima_msg_em ?? null).toBeNull();
  });

  it.each([
    ['pendente', BRUNO],
    ['de outra Administradora', BETO],
    ['Admin do cliente', CARLA],
  ])('alvo %s = 400 responsavel_invalido e nada muda', async (_, alvo) => {
    const antes = JSON.stringify(db().tabelas);
    const r = await definir(1, alvo, token.pai);
    expect(r).toMatchObject({
      status: 400,
      body: { code: 'responsavel_invalido', message: 'Esta pessoa não pode ser responsável por este chamado.' },
    });
    expect(JSON.stringify(db().tabelas)).toBe(antes);
  });

  it('null remove (evento sem nome); o mesmo de novo = mudou false, sem evento', async () => {
    await definir(1, ANA, token.pai);
    const igual = await definir(1, ANA, token.pai);
    expect(igual.body).toMatchObject({ mudou: false, evento: null });
    expect(eventos(1)).toHaveLength(1);

    const tirar = await definir(1, null, token.pai);
    expect(tirar.body).toMatchObject({ mudou: true, responsavel: null, evento: { responsavelNome: null } });
    expect(linhaTarefa(1).responsavel_usuario).toBeNull();
    expect(eventos(1)).toHaveLength(2);
    expect((await definir(1, null, token.pai)).body.mudou).toBe(false);
  });

  it('chamado de outra Administradora = 404', async () => {
    expect((await definir(4, ANA, token.pai)).status).toBe(404);
  });
});

describe('setResponsavel pelo cliente', () => {
  it('Admin do cliente escolhe outro Admin do cliente ou a si: ok', async () => {
    const outro = await definir(1, FILHA_A, token.carla);
    expect(outro.body).toMatchObject({ mudou: true, responsavel: { id: FILHA_A, lado: 'cliente', voce: false } });
    // O proprietário sem nome: '' no evento (null quer dizer "removeu").
    expect(outro.body.evento.responsavelNome).toBe('');
    const si = await definir(1, CARLA, token.carla);
    expect(si.body).toMatchObject({ mudou: true, responsavel: { id: CARLA, nome: 'Carla', voce: true } });
    expect(eventos(1).map((e) => e.autor_papel)).toEqual(['filha', 'filha']);
  });

  it.each([
    ['Analista do cliente', DAVI],
    ['Admin pendente', ELISA],
    ['usuário da Administradora', ANA],
  ])('alvo %s = 400', async (_, alvo) => {
    expect((await definir(1, alvo, token.carla)).body.code).toBe('responsavel_invalido');
  });

  it('chamado de outro cliente da mesma Administradora = 404', async () => {
    expect((await definir(3, CARLA, token.carla)).status).toBe(404);
  });

  it('Analista do cliente chamando = 403 perfil', async () => {
    expect((await definir(1, CARLA, token.davi)).body).toMatchObject({ code: 'perfil' });
    expect((await t({ type: 'responsaveis' }, token.davi)).status).toBe(403);
  });

  it('troca cruzada: o cliente troca um responsável da Administradora por um Admin dele, e a Administradora troca de volta', async () => {
    await definir(1, ANA, token.pai);
    const cliente = await definir(1, CARLA, token.carla);
    expect(cliente.body).toMatchObject({ mudou: true, responsavel: { id: CARLA } });
    const volta = await definir(1, ANA, token.pai);
    expect(volta.body).toMatchObject({ mudou: true, responsavel: { id: ANA } });
    expect(eventos(1).map((e) => [e.autor_papel, e.responsavel_nome])).toEqual([
      ['pai', 'Ana'],
      ['filha', 'Carla'],
      ['pai', 'Ana'],
    ]);
    // O cliente também tira o responsável da Administradora.
    expect((await definir(1, null, token.carla)).body).toMatchObject({ mudou: true, responsavel: null });
  });
});

describe('responsaveis', () => {
  it('Administradora: os usuários ativos dela (Admin e Analista), "você" primeiro', async () => {
    const r = await t({ type: 'responsaveis' }, token.ana);
    expect(r.body).toEqual([
      { id: ANA, nome: 'Ana', perfil: 'analista', voce: true },
      { id: PAI_A, nome: null, perfil: 'admin', voce: false },
    ]);
  });

  it('cliente Admin: só os Admins ativos do cliente', async () => {
    const r = await t({ type: 'responsaveis' }, token.carla);
    expect(r.body.map((u) => u.id)).toEqual([CARLA, FILHA_A]);
    expect(r.body.every((u) => u.perfil === 'admin')).toBe(true);
  });
});

describe('list e get com o responsável', () => {
  it('get devolve responsavel com lado para os dois lados (qualquer perfil)', async () => {
    await definir(1, CARLA, token.carla);
    const pai = await t({ type: 'get', taskId: 1 }, token.ana);
    expect(pai.body.task.responsavel).toEqual({ id: CARLA, nome: 'Carla', lado: 'cliente', voce: false });
    expect(pai.body.task).not.toHaveProperty('responsavel_usuario');
    const davi = await t({ type: 'get', taskId: 1 }, token.davi);
    expect(davi.body.task.responsavel).toEqual({ id: CARLA, nome: 'Carla', lado: 'cliente', voce: false });
    const carla = await t({ type: 'get', taskId: 1 }, token.carla);
    expect(carla.body.task.responsavel.voce).toBe(true);
    expect((await t({ type: 'get', taskId: 2 }, token.ana)).body.task.responsavel).toBeNull();
  });

  it('o nome é o atual do usuário', async () => {
    await definir(1, ANA, token.pai);
    db()
      .linhas('usuarios')
      .find((u) => u.id === ANA).nome = 'Ana Souza';
    expect((await t({ type: 'get', taskId: 1 }, token.pai)).body.task.responsavel.nome).toBe('Ana Souza');
    // O evento antigo guarda o nome da hora.
    expect(eventos(1)[0].responsavel_nome).toBe('Ana');
  });

  it('filtro meus / sem, combinável com status, e as contagens; uma consulta só a usuarios (sem N+1)', async () => {
    await definir(1, ANA, token.pai);
    await definir(2, PAI_A, token.pai);
    db().log.length = 0;
    const todos = await t({ type: 'list' }, token.ana);
    expect(todos.body.counts).toMatchObject({ total: 3, meus: 1, semResponsavel: 1 });
    expect(todos.body.tasks.map((x) => [x.id, x.responsavel?.nome ?? null])).toEqual([
      [3, null],
      [2, null],
      [1, 'Ana'],
    ]);
    expect(todos.body.tasks.find((x) => x.id === 2).responsavel).toMatchObject({ id: PAI_A, lado: 'administradora' });
    expect(db().log.filter((l) => l.tabela === 'usuarios' && l.op === 'select')).toHaveLength(1);

    const meus = await t({ type: 'list', responsavel: 'meus' }, token.ana);
    expect(meus.body.tasks.map((x) => x.id)).toEqual([1]);
    const sem = await t({ type: 'list', responsavel: 'sem' }, token.ana);
    expect(sem.body.tasks.map((x) => x.id)).toEqual([3]);
    const semConcluido = await t({ type: 'list', responsavel: 'sem', status: 'concluido' }, token.ana);
    expect(semConcluido.body.tasks).toEqual([]);
    expect((await t({ type: 'list', responsavel: 'outro' }, token.ana)).status).toBe(400);
  });

  it('mensagens devolve o evento com responsavelNome', async () => {
    await definir(1, ANA, token.pai);
    const r = await t({ type: 'mensagens', taskId: 1 }, token.carla);
    expect(r.body.eventos).toEqual([
      expect.objectContaining({ tipo: 'responsavel', autorPapel: 'pai', responsavelNome: 'Ana', meu: false }),
    ]);
  });
});

describe('remover e rebaixar usuários', () => {
  it('remover o usuário: o chamado fica sem responsável e o evento mantém o nome', async () => {
    await definir(1, ANA, token.pai);
    const r = await chamar(account, { body: { type: 'deleteUsuario', id: ANA }, token: token.pai });
    expect(r.status).toBe(200);
    expect(linhaTarefa(1).responsavel_usuario).toBeNull();
    expect(eventos(1)[0].responsavel_nome).toBe('Ana');
  });

  it('rebaixar um Admin do cliente para Analista: sai dos chamados do cliente', async () => {
    await definir(1, CARLA, token.carla);
    await definir(2, CARLA, token.carla);
    const r = await chamar(account, {
      body: { type: 'updateUsuario', clienteUuid: FILHA_A, id: CARLA, perfil: 'analista' },
      token: token.pai,
    });
    expect(r.status).toBe(200);
    expect([linhaTarefa(1).responsavel_usuario, linhaTarefa(2).responsavel_usuario]).toEqual([null, null]);
  });

  it('rebaixar um Admin da Administradora não tira ninguém (qualquer perfil da Administradora pode)', async () => {
    db()
      .linhas('usuarios')
      .find((u) => u.id === ANA).perfil = 'admin';
    await definir(1, ANA, token.pai);
    await chamar(account, { body: { type: 'updateUsuario', id: ANA, perfil: 'analista' }, token: token.pai });
    expect(linhaTarefa(1).responsavel_usuario).toBe(ANA);
  });
});

describe('status só com responsável', () => {
  const mudar = (taskId, status, tk, extra) => t({ type: 'updateStatus', taskId, status, ...extra }, tk);

  it.each([
    ['Administradora', 'pai', 'concluido'],
    ['Admin do cliente', 'carla', 'cancelado'],
  ])('%s sem responsável = 422 sem_responsavel e nada muda', async (_, quem, status) => {
    const r = await mudar(1, status, token[quem]);
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: 'sem_responsavel',
      message: 'Defina um responsável antes de mudar o status do chamado.',
    });
    expect(linhaTarefa(1).status).toBe('aberto');
    expect(eventos(1)).toEqual([]);
    expect(emails).toHaveLength(0);
  });

  it('com responsável (de qualquer lado) muda; tirar o responsável bloqueia de novo', async () => {
    await definir(1, CARLA, token.carla);
    expect((await mudar(1, 'em_andamento', token.pai)).status).toBe(200);
    await definir(1, null, token.pai);
    expect((await mudar(1, 'concluido', token.ana)).body.code).toBe('sem_responsavel');
    expect(linhaTarefa(1).status).toBe('em_andamento');
  });

  it('só comentar (mesmo status) continua livre sem responsável', async () => {
    const r = await mudar(1, 'aberto', token.pai, { comentario: 'Olhando.' });
    expect(r.status).toBe(200);
    expect(r.body.mudou).toBe(false);
  });

  it('chamado de outra empresa continua 404 (não revela se tem responsável)', async () => {
    expect((await mudar(4, 'concluido', token.pai)).status).toBe(404);
  });

  it('em inglês', async () => {
    const r = await chamar(tasks, {
      body: { type: 'updateStatus', taskId: 1, status: 'concluido' },
      token: token.pai,
      headers: { 'x-idioma': 'en' },
    });
    expect(r.body.message).toBe('Assign someone to the ticket before changing its status.');
  });
});

describe('e-mail para o responsável', () => {
  it('sai para quem foi definido, no idioma dele, com o link do chamado', async () => {
    await definir(1, ANA, token.pai);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'ana@pai', tipo: 'responsavel', subject: 'You were assigned ticket #1' });
    expect(emails[0].html).toContain('/tarefas?chamado=1');
    expect(emails[0].html).toContain('T-1');
  });

  it('em pt-BR para quem não escolheu idioma, com quem atribuiu', async () => {
    await definir(1, FILHA_A, token.carla);
    expect(emails[0]).toMatchObject({ to: 'a@filha', subject: 'Você é o responsável pelo chamado #1' });
    expect(emails[0].html).toContain('Carla definiu você como responsável');
  });

  it('não sai para quem se escolheu, nem com o aviso desligado, nem ao tirar', async () => {
    await definir(1, ANA, token.ana);
    expect(emails).toHaveLength(0);
    db()
      .linhas('usuarios')
      .find((u) => u.id === ANA).email_mensagens = false;
    await definir(2, ANA, token.pai);
    await definir(2, null, token.pai);
    expect(emails).toHaveLength(0);
  });
});
