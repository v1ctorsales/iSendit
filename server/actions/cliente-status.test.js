/*
 * Admin do cliente (migration 014): vê o script do chamado e muda o status dos chamados que a empresa dele abriu
 * (`mudar_status_chamado`). O Analista do cliente continua sem script e sem status. Supabase falso em memória, sem
 * e-mail real.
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
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_A2 = 'aaaaaaaa-2222-4000-8000-0000000000a2';
const PAI_ANALISTA = 'aaaaaaaa-0000-4000-8000-0000000000b1';
const CLIENTE_ADMIN = 'aaaaaaaa-1111-4000-8000-0000000000c1';
const CLIENTE_ANALISTA = 'aaaaaaaa-1111-4000-8000-0000000000c2';

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 2, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
  filhaA2: {
    id: 3,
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
  pai: tokenDe(EMPRESAS.paiA),
  paiAnalista: tokenDe(EMPRESAS.paiA, { id: PAI_ANALISTA, perfil: 'analista' }),
  clienteAdmin: tokenDe(EMPRESAS.filhaA, { id: CLIENTE_ADMIN, perfil: 'admin' }),
  clienteAnalista: tokenDe(EMPRESAS.filhaA, { id: CLIENTE_ANALISTA, perfil: 'analista' }),
  outroCliente: tokenDe(EMPRESAS.filhaA2),
};

const tarefa = (id, extra) => ({
  id,
  numero: id,
  created_at: `2026-01-0${id}`,
  nome: `T-${id}`,
  type: 'fqdn',
  status: 'aberto',
  localidade: 'MATRIZ',
  empresa_origem: 'Cliente A',
  empresa_destino: 'MSP A',
  empresa_origem_uuid: FILHA_A,
  empresa_destino_uuid: PAI_A,
  script: 'config firewall address\n    edit "X"\n    next\nend',
  script_formato: 'texto',
  // 015: o status só muda com responsável; aqui, o proprietário da Administradora (id = uuid da empresa).
  responsavel_usuario: PAI_A,
  ...extra,
});

beforeEach(() => {
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas: empresasDoBanco(),
    usuarios: [
      ...proprietariosDe(empresasDoBanco()),
      usuario({ id: PAI_ANALISTA, empresa: PAI_A, email: 'ana@pai', senha: 'x', perfil: 'analista', nome: 'Ana' }),
      usuario({
        id: CLIENTE_ADMIN,
        empresa: FILHA_A,
        email: 'carla@filha',
        senha: 'x',
        perfil: 'admin',
        nome: 'Carla',
      }),
      usuario({ id: CLIENTE_ANALISTA, empresa: FILHA_A, email: 'davi@filha', senha: 'x', nome: 'Davi' }),
    ],
    localidades: [{ id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A }],
    objetos: [
      {
        id: 50,
        nome: 'X',
        info: 'set fqdn "x.com"',
        localidade: 'MATRIZ',
        empresa: PAI_A,
        origem: 'tarefa',
        tarefa_id: 1,
      },
      {
        id: 51,
        nome: 'Y',
        info: 'set fqdn "y.com"',
        localidade: 'MATRIZ',
        empresa: PAI_A,
        origem: 'tarefa',
        tarefa_id: 2,
      },
      { id: 52, nome: 'Z', info: 'set fqdn "z.com"', localidade: 'MATRIZ', empresa: PAI_A, origem: 'import' },
    ],
    tasks: [
      tarefa(1),
      tarefa(2),
      tarefa(3, { empresa_origem: 'Cliente A2', empresa_origem_uuid: FILHA_A2 }),
      tarefa(4, { status: 'aguardando_cliente' }),
    ],
  });
  esquecerConferencia();
  emails.length = 0;
});

const t = (body, tk) => chamar(tasks, { body, token: tk });
const status = (taskId, s, tk, comentario) =>
  t({ type: 'updateStatus', taskId, status: s, ...(comentario ? { comentario } : {}) }, tk);
const linhaTarefa = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const eventos = (id) =>
  db()
    .linhas('tarefa_mensagens')
    .filter((m) => m.tarefa_id === id);
const objetos = () =>
  db()
    .linhas('objetos')
    .map((o) => o.id)
    .sort();

describe('tasks.get: o script (014)', () => {
  it('Admin do cliente recebe o script; Analista do cliente não; a Administradora (Admin e Analista) recebe', async () => {
    const admin = await t({ type: 'get', taskId: 1 }, token.clienteAdmin);
    expect(admin.status).toBe(200);
    expect(admin.body.task).toMatchObject({ script: tarefa(1).script, script_formato: 'texto' });

    const analista = await t({ type: 'get', taskId: 1 }, token.clienteAnalista);
    expect(analista.status).toBe(200);
    expect(analista.body.task).not.toHaveProperty('script');
    expect(analista.body.task).not.toHaveProperty('script_formato');

    for (const tk of [token.pai, token.paiAnalista]) {
      const r = await t({ type: 'get', taskId: 1 }, tk);
      expect(r.body.task.script).toBe(tarefa(1).script);
    }
  });

  it('chamado de outro cliente (mesma Administradora) = 404', async () => {
    expect((await t({ type: 'get', taskId: 3 }, token.clienteAdmin)).status).toBe(404);
  });
});

describe('updateStatus pelo Admin do cliente (014)', () => {
  it('em_andamento, concluido e aberto: ok, com evento do cliente e o nome de quem mudou', async () => {
    for (const s of ['em_andamento', 'concluido', 'aberto']) {
      const r = await status(1, s, token.clienteAdmin);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ task: { id: 1, status: s }, mudou: true });
      expect(r.body.evento).toMatchObject({ autorPapel: 'filha', autorNome: 'Carla', meu: true, meuUsuario: true });
    }
    expect(linhaTarefa(1).status).toBe('aberto');
    const evs = eventos(1);
    expect(evs).toHaveLength(3);
    for (const e of evs) {
      expect(e).toMatchObject({ autor_papel: 'filha', autor_uuid: FILHA_A, autor_usuario: CLIENTE_ADMIN });
    }
    expect(evs.map((e) => e.status_novo)).toEqual(['em_andamento', 'concluido', 'aberto']);
  });

  it('com comentário: a conversa fica "nova" para a Administradora e lida para o cliente', async () => {
    const r = await status(1, 'concluido', token.clienteAdmin, 'Aplicado por nós, obrigado.');
    expect(r.status).toBe(200);
    expect(r.body.evento.texto).toBe('Aplicado por nós, obrigado.');
    expect(linhaTarefa(1)).toMatchObject({ ultima_msg_papel: 'filha' });
    expect(linhaTarefa(1).lida_filha_em).toBeTruthy();

    const lista = await t({ type: 'list' }, token.pai);
    expect(lista.body.tasks.find((x) => x.id === 1).naoLida).toBe(true);
    const doCliente = await t({ type: 'list' }, token.clienteAdmin);
    expect(doCliente.body.tasks.find((x) => x.id === 1).naoLida).toBe(false);
  });

  it('aguardando_cliente = 422 status_nao_permitido e nada muda (com ou sem comentário)', async () => {
    const antes = JSON.stringify(db().tabelas);
    for (const comentario of [undefined, 'x']) {
      const r = await status(1, 'aguardando_cliente', token.clienteAdmin, comentario);
      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({
        code: 'status_nao_permitido',
        message: 'Este status só pode ser definido pela administradora.',
      });
    }
    expect(JSON.stringify(db().tabelas)).toBe(antes);
    expect(emails).toEqual([]);
  });

  it('o 422 sai em inglês com X-Idioma: en', async () => {
    const r = await chamar(tasks, {
      body: { type: 'updateStatus', taskId: 1, status: 'aguardando_cliente' },
      token: token.clienteAdmin,
      headers: { 'x-idioma': 'en' },
    });
    expect(r.body.message).toBe('Only the provider can set this status.');
  });

  it('num chamado em aguardando_cliente, o cliente pode mudar para outro status', async () => {
    const r = await status(4, 'em_andamento', token.clienteAdmin);
    expect(r.status).toBe(200);
    expect(linhaTarefa(4).status).toBe('em_andamento');
  });

  it('cancelado remove só os objetos daquele chamado (na empresa da Administradora); voltar não recria', async () => {
    const r = await status(1, 'cancelado', token.clienteAdmin);
    expect(r.status).toBe(200);
    expect(objetos()).toEqual([51, 52]);
    await status(1, 'aberto', token.clienteAdmin);
    expect(objetos()).toEqual([51, 52]);
  });

  it('chamado de outro cliente da mesma Administradora = 404 e nada muda', async () => {
    const antes = JSON.stringify(db().tabelas);
    const r = await status(3, 'cancelado', token.clienteAdmin);
    expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    expect(JSON.stringify(db().tabelas)).toBe(antes);
  });

  it('Analista do cliente = 403 perfil e nada muda', async () => {
    const antes = JSON.stringify(db().tabelas);
    const r = await status(1, 'concluido', token.clienteAnalista);
    expect(r).toMatchObject({ status: 403, body: { code: 'perfil' } });
    expect(JSON.stringify(db().tabelas)).toBe(antes);
  });
});

describe('aviso por e-mail quando o cliente muda o status (014)', () => {
  it('vai para os usuários da Administradora (não para o cliente), sem o comentário', async () => {
    await status(1, 'concluido', token.clienteAdmin, 'comentario-secreto');
    const para = emails.map((e) => e.to).sort();
    expect(para).toEqual(['a@pai', 'ana@pai']);
    expect(emails[0]).toMatchObject({ tipo: 'conversa', subject: 'Cliente A mudou o chamado #1 para Concluído' });
    for (const e of emails) {
      expect(e.html).not.toContain('comentario-secreto');
    }
  });

  it('no máximo um aviso a cada 10 minutos; cancelar ignora o intervalo', async () => {
    await status(1, 'em_andamento', token.clienteAdmin);
    expect(emails).toHaveLength(2);
    await status(1, 'concluido', token.clienteAdmin);
    expect(emails).toHaveLength(2);
    await status(1, 'cancelado', token.clienteAdmin);
    expect(emails).toHaveLength(4);
    expect(emails.at(-1).subject).toBe('Cliente A mudou o chamado #1 para Cancelado');
  });

  it('a Administradora mudando o status continua avisando o cliente (comentário) como antes', async () => {
    await status(1, 'concluido', token.pai, 'feito');
    expect(emails.map((e) => e.to).sort()).toEqual(['a@filha', 'carla@filha', 'davi@filha']);
    expect(emails[0].subject).toBe('Novo comentário no chamado #1: T-1');
  });
});
