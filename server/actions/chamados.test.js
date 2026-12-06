/*
 * Chamados (migration 011): número por Administradora, status "aguardando_cliente", conversa cifrada, comentário ao
 * mudar o status, "mensagem nova" na lista, avisos por e-mail e a preferência emailMensagens. Supabase falso em memória
 * (as funções SQL da 011 reescritas em JS em server/test/fake-supabase.js), sem e-mail real.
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
  // Lote (012): um e-mail por destinatário, cada um passa pelo enviarEmail falso (mesma lista `emails`).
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
import { inventariosDeRegra } from '../test/inventario-regra.js';
import { chamar } from '../test/chamar.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import account from '../../api/account.js';
import localidades from '../../api/localidades.js';
import tasks from '../../api/tasks.js';
import { LIMITE_MENSAGENS_MINUTO } from './tasks.js';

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

const tarefa = (id, extra) => ({
  id,
  created_at: `2026-01-0${id}`,
  nome: `T-${id}`,
  type: 'regrafw',
  status: 'aberto',
  localidade: 'MATRIZ',
  empresa_origem: 'Cliente A',
  empresa_destino: 'MSP A',
  empresa_origem_uuid: FILHA_A,
  empresa_destino_uuid: PAI_A,
  // 015: o status só muda com responsável; aqui, o proprietário da Administradora (id = uuid da empresa).
  responsavel_usuario: PAI_A,
  ...extra,
});

beforeEach(() => {
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas: Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false })),
    usuarios: proprietariosDe(
      Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }))
    ),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    // T0 fase 2: a regra só com o que existe no inventário (port1, all, HTTPS e SSH nas duas MATRIZ).
    ...inventariosDeRegra([PAI_A, 'MATRIZ'], [PAI_B, 'MATRIZ']),
    tasks: [
      tarefa(1, { numero: 1 }),
      tarefa(2, { numero: 2 }),
      tarefa(3, {
        numero: 1,
        empresa_origem: 'Cliente B',
        empresa_destino: 'MSP B',
        empresa_origem_uuid: FILHA_B,
        empresa_destino_uuid: PAI_B,
      }),
    ],
  });
  esquecerConferencia();
  emails.length = 0;
});

const t = (body, tk) => chamar(tasks, { body, token: tk });
const linhaTarefa = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const linhaEmpresa = (uuid) =>
  db()
    .linhas('empresas')
    .find((e) => e.uuid === uuid);
// 012: preferências (idioma, avisos) são do usuário; o proprietário tem id = uuid da empresa.
const linhaUsuario = (id) =>
  db()
    .linhas('usuarios')
    .find((u) => u.id === id);
const eventos = (id) =>
  db()
    .linhas('tarefa_mensagens')
    .filter((m) => m.tarefa_id === id);

const regra = {
  type: 'createRegra',
  nomeRegra: 'R1',
  porta: 'HTTPS',
  interfaceOrigem: 'port1',
  interfaceDestino: 'any',
  objetoorigem: 'all',
  objetodestino: 'all',
  action: 'accept',
  localidade: 'MATRIZ',
};

/* ------------------------------------------------------------------ */
/* A. Número do chamado                                                */
/* ------------------------------------------------------------------ */

describe('número do chamado (A)', () => {
  it('chamados novos da mesma Administradora recebem números seguidos; outra Administradora começa em 1', async () => {
    db().tabelas.tasks = [];
    const r1 = await t(regra, token.filhaA);
    const r2 = await t({ ...regra, type: 'createObjeto', formType: 'fqdn', nomeObj: 'X', fqdn: 'x.com' }, token.filhaA);
    const r3 = await t(regra, token.filhaB);
    expect([r1.body.numero, r2.body.numero, r3.body.numero]).toEqual([1, 2, 1]);
    expect(linhaTarefa(r2.body.taskId).numero).toBe(2);
  });

  it('continua do maior número existente e vai no começo do assunto do e-mail', async () => {
    const r = await t(regra, token.filhaA);
    expect(r.body.numero).toBe(3);
    expect(emails[0].subject.startsWith('#3 ')).toBe(true);
  });

  it('lista e detalhe trazem o número', async () => {
    const lista = await t({ type: 'list' }, token.paiA);
    expect(lista.body.tasks.map((x) => x.numero)).toEqual([2, 1]);
    const filha = await t({ type: 'get', taskId: 2 }, token.filhaA);
    expect(filha.body.task.numero).toBe(2);
  });

  it('busca por #2 e por 2 acha o chamado; busca por texto continua igual', async () => {
    for (const busca of ['#2', '2']) {
      const r = await t({ type: 'list', busca }, token.paiA);
      expect(r.body.tasks.map((x) => x.id)).toEqual([2]);
    }
    const texto = await t({ type: 'list', busca: 'T-1' }, token.paiA);
    expect(texto.body.tasks.map((x) => x.id)).toEqual([1]);
    // O número de outra Administradora não aparece.
    const outra = await t({ type: 'list', busca: '#1' }, token.paiB);
    expect(outra.body.tasks.map((x) => x.id)).toEqual([3]);
  });
});

/* ------------------------------------------------------------------ */
/* B. Aguardando cliente                                               */
/* ------------------------------------------------------------------ */

describe('status aguardando_cliente (B)', () => {
  it('exige comentário; com comentário muda e entra na contagem', async () => {
    const sem = await t({ type: 'updateStatus', taskId: 1, status: 'aguardando_cliente' }, token.paiA);
    expect(sem.status).toBe(400);
    expect(sem.body.code).toBe('validacao');
    const espacos = await t(
      { type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: '   ' },
      token.paiA
    );
    expect(espacos.status).toBe(400);
    expect(linhaTarefa(1).status).toBe('aberto');

    const ok = await t(
      { type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: 'Valide o IP' },
      token.paiA
    );
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ mudou: true, task: { id: 1, status: 'aguardando_cliente' } });
    const lista = await t({ type: 'list' }, token.paiA);
    expect(lista.body.counts.aguardando_cliente).toBe(1);
    const filtrada = await t({ type: 'list', status: 'aguardando_cliente' }, token.paiA);
    expect(filtrada.body.tasks.map((x) => x.id)).toEqual([1]);
  });

  it('import mantém o objeto de uma tarefa aguardando_cliente', async () => {
    const r = await t(
      { ...regra, type: 'createObjeto', formType: 'fqdn', nomeObj: 'OBJ', fqdn: 'x.com' },
      token.filhaA
    );
    await t(
      { type: 'updateStatus', taskId: r.body.taskId, status: 'aguardando_cliente', comentario: 'ok?' },
      token.paiA
    );
    const imp = await chamar(localidades, {
      body: {
        type: 'import',
        localidade: 'MATRIZ',
        conteudo: 'config system interface\n    edit "port2"\n    next\nend\n',
      },
      token: token.paiA,
    });
    expect(imp.status).toBe(200);
    expect(imp.body.objetosDeTarefaMantidos).toBe(1);
  });
});

/* ------------------------------------------------------------------ */
/* C. Conversa                                                         */
/* ------------------------------------------------------------------ */

describe('conversa (C)', () => {
  const enviar = (taskId, texto, tk) => t({ type: 'enviarMensagem', taskId, texto }, tk);
  const mensagens = (taskId, tk, extra = {}) => t({ type: 'mensagens', taskId, ...extra }, tk);

  it('dono lê e escreve; o texto fica cifrado no banco e volta em claro', async () => {
    const r = await enviar(1, 'Pode liberar\nhoje?', token.filhaA);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ statusMudou: false, status: 'aberto' });
    expect(r.body.evento).toMatchObject({
      tipo: 'mensagem',
      autorPapel: 'filha',
      texto: 'Pode liberar\nhoje?',
      meu: true,
    });
    expect(r.body.evento).not.toHaveProperty('autor_uuid');

    const linha = eventos(1)[0];
    expect(linha.texto.startsWith('enc:v')).toBe(true);
    expect(JSON.stringify(db().tabelas)).not.toContain('Pode liberar');
    expect(textoPuroNoBanco(db(), { ignorar: { tasks: [1, 2, 3] } })).toEqual([]);
    expect(claro('tarefa_mensagens', linha).texto).toBe('Pode liberar\nhoje?');

    const lido = await mensagens(1, token.paiA);
    expect(lido.body.maisAntigos).toBe(false);
    expect(lido.body.eventos).toEqual([
      expect.objectContaining({ texto: 'Pode liberar\nhoje?', autorPapel: 'filha', meu: false }),
    ]);
    expect(lido.body.eventos[0]).not.toHaveProperty('autor_uuid');
  });

  it('outra empresa e id inexistente = 404, nos dois papéis', async () => {
    for (const tk of [token.paiB, token.filhaB]) {
      expect((await mensagens(1, tk)).status).toBe(404);
      expect((await enviar(1, 'oi', tk)).status).toBe(404);
      expect((await t({ type: 'marcarLida', taskId: 1 }, tk)).status).toBe(404);
    }
    for (const tk of [token.paiA, token.filhaA]) {
      expect((await mensagens(999, tk)).status).toBe(404);
      expect((await enviar(999, 'oi', tk)).body.code).toBe('nao_encontrada');
    }
    expect(db().linhas('tarefa_mensagens')).toEqual([]);
  });

  it.each([
    ['vazio', ''],
    ['só espaços', '   \n  '],
    ['maior que 4000', 'x'.repeat(4001)],
    ['caractere de controle', 'a\u0007b'],
  ])('texto %s = 400', async (_nome, texto) => {
    const r = await enviar(1, texto, token.filhaA);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('validacao');
  });

  it('aceita quebra de linha e tab; \\r\\n vira \\n', async () => {
    const r = await enviar(1, 'a\r\n\tb', token.paiA);
    expect(r.status).toBe(200);
    expect(r.body.evento.texto).toBe('a\n\tb');
  });

  it('Cliente respondendo aguardando_cliente volta para em_andamento com evento automático', async () => {
    await t({ type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: 'Valide' }, token.paiA);
    const r = await enviar(1, 'Validado', token.filhaA);
    expect(r.body).toMatchObject({ statusMudou: true, status: 'em_andamento' });
    expect(linhaTarefa(1).status).toBe('em_andamento');
    const lido = await mensagens(1, token.paiA);
    expect(lido.body.eventos.map((e) => [e.tipo, e.statusNovo, e.automatico])).toEqual([
      ['status', 'aguardando_cliente', false],
      ['mensagem', null, false],
      ['status', 'em_andamento', true],
    ]);
  });

  it('Administradora escrevendo não muda o status', async () => {
    await t({ type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: 'Valide' }, token.paiA);
    const r = await enviar(1, 'Lembrete', token.paiA);
    expect(r.body).toMatchObject({ statusMudou: false, status: 'aguardando_cliente' });
  });

  it('naoLida: verdadeiro depois de mensagem do outro lado, falso depois de marcarLida e para quem escreveu', async () => {
    await enviar(1, 'oi', token.filhaA);
    const naoLida = async (tk, id = 1) => (await t({ type: 'list' }, tk)).body.tasks.find((x) => x.id === id).naoLida;
    expect(await naoLida(token.paiA)).toBe(true);
    expect(await naoLida(token.filhaA)).toBe(false);
    expect(await naoLida(token.paiA, 2)).toBe(false);

    expect((await t({ type: 'marcarLida', taskId: 1 }, token.paiA)).body).toEqual({ ok: true });
    expect(await naoLida(token.paiA)).toBe(false);

    await enviar(1, 'resposta', token.paiA);
    expect(await naoLida(token.filhaA)).toBe(true);
    expect(await naoLida(token.paiA)).toBe(false);
    const lista = await t({ type: 'list' }, token.paiA);
    expect(lista.body.tasks[0]).not.toHaveProperty('ultima_msg_em');
    expect(lista.body.tasks[0]).not.toHaveProperty('lida_pai_em');
  });

  it(`limite de ${LIMITE_MENSAGENS_MINUTO} mensagens por minuto por empresa = 429`, async () => {
    const agora = new Date().toISOString();
    db().tabelas.tarefa_mensagens = Array.from({ length: LIMITE_MENSAGENS_MINUTO }, (_, i) => ({
      id: 5000 + i,
      created_at: agora,
      tarefa_id: 2,
      autor_papel: 'filha',
      autor_uuid: FILHA_A,
      tipo: 'mensagem',
      texto: cifrarLinha('tarefa_mensagens', { texto: 'x' }).texto,
    }));
    const r = await enviar(1, 'mais uma', token.filhaA);
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('limite_mensagens');
    // A outra empresa não é afetada.
    expect((await enviar(1, 'oi', token.paiA)).status).toBe(200);
  });

  it('"carregar anteriores" com antesDe e maisAntigos', async () => {
    db().tabelas.tarefa_mensagens = Array.from({ length: 105 }, (_, i) => ({
      id: 6000 + i,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      tarefa_id: 1,
      autor_papel: i % 2 ? 'pai' : 'filha',
      autor_uuid: i % 2 ? PAI_A : FILHA_A,
      tipo: 'mensagem',
      texto: cifrarLinha('tarefa_mensagens', { texto: `m${i}` }).texto,
    }));
    const p1 = await mensagens(1, token.filhaA);
    expect(p1.body.eventos).toHaveLength(100);
    expect(p1.body.maisAntigos).toBe(true);
    expect(p1.body.eventos[0].texto).toBe('m5');
    expect(p1.body.eventos.at(-1).texto).toBe('m104');
    const p2 = await mensagens(1, token.filhaA, { antesDe: p1.body.eventos[0].id });
    expect(p2.body.eventos.map((e) => e.texto)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
    expect(p2.body.maisAntigos).toBe(false);
  });

  it('apagar o chamado apaga a conversa', async () => {
    await enviar(1, 'oi', token.filhaA);
    await enviar(2, 'oi', token.filhaA);
    expect((await t({ type: 'delete', taskId: 1 }, token.paiA)).status).toBe(200);
    expect(
      db()
        .linhas('tarefa_mensagens')
        .map((m) => m.tarefa_id)
    ).toEqual([2]);
  });
});

/* ------------------------------------------------------------------ */
/* D. Comentário ao mudar o status e avisos                            */
/* ------------------------------------------------------------------ */

describe('updateStatus com comentário (D)', () => {
  it('sem comentário: muda, grava o evento sem texto e não manda e-mail', async () => {
    const r = await t({ type: 'updateStatus', taskId: 1, status: 'em_andamento' }, token.paiA);
    expect(r.body).toMatchObject({ mudou: true, task: { id: 1, status: 'em_andamento' } });
    expect(r.body.evento).toMatchObject({
      tipo: 'status',
      statusAnterior: 'aberto',
      statusNovo: 'em_andamento',
      texto: null,
    });
    expect(emails).toEqual([]);
  });

  it('com comentário: cifrado no banco e avisa o Cliente sem o texto', async () => {
    const r = await t(
      { type: 'updateStatus', taskId: 1, status: 'concluido', comentario: 'Regra <b>aplicada</b>' },
      token.paiA
    );
    expect(r.body.evento.texto).toBe('Regra <b>aplicada</b>');
    expect(eventos(1)[0].texto.startsWith('enc:v')).toBe(true);
    expect(JSON.stringify(db().tabelas)).not.toContain('aplicada');
    expect(emails).toHaveLength(1);
    expect(emails[0].to).toBe('a@filha');
    expect(emails[0].tipo).toBe('conversa');
    expect(emails[0].subject).toBe('Novo comentário no chamado #1: T-1');
    expect(emails[0].html).not.toContain('aplicada');
    expect(emails[0].html).toContain('/tarefas?chamado=1&amp;aba=conversa');
  });

  it('mesmo status sem comentário = 200 sem mudança; com comentário = mensagem', async () => {
    const nada = await t({ type: 'updateStatus', taskId: 1, status: 'aberto' }, token.paiA);
    expect(nada.body).toMatchObject({ mudou: false, evento: null, task: { status: 'aberto' } });
    expect(eventos(1)).toEqual([]);
    const coment = await t({ type: 'updateStatus', taskId: 1, status: 'aberto', comentario: 'Olhando' }, token.paiA);
    expect(coment.body).toMatchObject({ mudou: false, evento: { tipo: 'mensagem', texto: 'Olhando' } });
  });

  it('cancelar continua removendo o objeto da tarefa', async () => {
    const r = await t(
      { ...regra, type: 'createObjeto', formType: 'fqdn', nomeObj: 'OBJ', fqdn: 'x.com' },
      token.filhaA
    );
    const daTarefa = () =>
      db()
        .linhas('objetos')
        .filter((o) => o.tarefa_id === r.body.taskId);
    expect(daTarefa()).toHaveLength(1);
    await t({ type: 'setResponsavel', taskId: r.body.taskId, responsavelId: PAI_A }, token.paiA);
    await t({ type: 'updateStatus', taskId: r.body.taskId, status: 'cancelado' }, token.paiA);
    expect(daTarefa()).toHaveLength(0);
  });

  it('outra empresa = 404 e nada muda (o cliente: server/actions/cliente-status.test.js)', async () => {
    const outra = await t({ type: 'updateStatus', taskId: 1, status: 'concluido', comentario: 'x' }, token.paiB);
    expect(outra.status).toBe(404);
    expect(linhaTarefa(1).status).toBe('aberto');
    expect(eventos(1)).toEqual([]);
  });
});

describe('avisos por e-mail de conversa (D.3)', () => {
  const enviar = (taskId, texto, tk) => t({ type: 'enviarMensagem', taskId, texto }, tk);

  it('mensagem do Cliente avisa a Administradora e vice-versa, sem o texto', async () => {
    await enviar(1, 'segredo-do-cliente', token.filhaA);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'a@pai', tipo: 'conversa', subject: 'Nova mensagem no chamado #1: T-1' });
    expect(emails[0].html).toContain('Cliente A');
    expect(emails[0].html).not.toContain('segredo-do-cliente');
    expect(emails[0].text ?? '').not.toContain('segredo-do-cliente');

    await enviar(1, 'segredo-da-pai', token.paiA);
    expect(emails).toHaveLength(2);
    expect(emails[1].to).toBe('a@filha');
    expect(emails[1].html).toContain('MSP A');
    expect(emails[1].html).not.toContain('segredo-da-pai');
  });

  it('segunda mensagem em menos de 10 min não manda; depois de 10 min manda', async () => {
    await enviar(1, 'um', token.filhaA);
    await enviar(1, 'dois', token.filhaA);
    expect(emails).toHaveLength(1);
    linhaTarefa(1).aviso_pai_em = new Date(Date.now() - 11 * 60 * 1000).toISOString();
    await enviar(1, 'três', token.filhaA);
    expect(emails).toHaveLength(2);
  });

  it('aguardando_cliente manda mesmo dentro dos 10 min', async () => {
    await enviar(1, 'oi', token.paiA);
    expect(emails).toHaveLength(1);
    await t({ type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: 'Valide' }, token.paiA);
    expect(emails).toHaveLength(2);
    expect(emails[1].subject).toBe('Chamado #1 aguarda sua ação: T-1');
  });

  it('preferência desligada não manda', async () => {
    linhaUsuario(PAI_A).email_mensagens = false;
    await enviar(1, 'oi', token.filhaA);
    expect(emails).toEqual([]);
    // A reserva não foi gasta: religar volta a avisar na hora.
    linhaUsuario(PAI_A).email_mensagens = true;
    await enviar(1, 'oi de novo', token.filhaA);
    expect(emails).toHaveLength(1);
  });

  it('no idioma do destinatário', async () => {
    linhaUsuario(FILHA_A).idioma = 'en';
    await t({ type: 'updateStatus', taskId: 1, status: 'aguardando_cliente', comentario: 'Check' }, token.paiA);
    expect(emails[0].subject).toBe('Task #1 needs your action: T-1');
    expect(emails[0].html).toContain('Settings &gt; Preferences');
  });

  it('falha no e-mail não falha a requisição', async () => {
    const { enviarEmail } = await import('../mailer.js');
    enviarEmail.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'rede' }));
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await enviar(1, 'oi', token.filhaA);
    expect(r.status).toBe(200);
    expect(erro.mock.calls.flat().join(' ')).not.toContain('oi');
    erro.mockRestore();
  });
});

describe('preferência emailMensagens', () => {
  const prefs = (body, tk = token.filhaA) =>
    chamar(account, { body: { type: 'updatePreferencias', ...body }, token: tk });

  it('me devolve emailMensagens (ligado por padrão)', async () => {
    const r = await chamar(account, { body: { type: 'me' }, token: token.paiA });
    expect(r.body.emailMensagens).toBe(true);
  });

  it('só emailMensagens, só idioma, os dois e nenhum (400)', async () => {
    linhaUsuario(FILHA_A).idioma = 'en';
    const so = await prefs({ emailMensagens: false });
    expect(so.body).toMatchObject({ emailMensagens: false, idioma: 'en' });
    expect(linhaUsuario(FILHA_A)).toMatchObject({ email_mensagens: false, idioma: 'en' });

    const idioma = await prefs({ idioma: 'pt-BR' });
    expect(idioma.body).toMatchObject({ idioma: 'pt-BR', emailMensagens: false });

    const dois = await prefs({ idioma: null, emailMensagens: true });
    expect(dois.body).toMatchObject({ idioma: null, emailMensagens: true });

    const nenhum = await prefs({});
    expect(nenhum.status).toBe(400);
    const errado = await prefs({ emailMensagens: 'sim' });
    expect(errado.status).toBe(400);

    const me = await chamar(account, { body: { type: 'me' }, token: token.filhaA });
    expect(me.body.emailMensagens).toBe(true);
  });

  it('grava só no usuário da sessão (preferência pessoal, 012)', async () => {
    await prefs({ emailMensagens: false, uuid: PAI_A, empresa: PAI_A, id: PAI_A });
    expect(linhaUsuario(PAI_A).email_mensagens).toBe(true);
    expect(linhaUsuario(FILHA_A).email_mensagens).toBe(false);
    expect(linhaEmpresa(FILHA_A).email_mensagens).toBeUndefined();
  });
});
