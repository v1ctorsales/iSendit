/*
 * Auditoria, fase 2 (migration 021): cancelamento em cascata. Cancelar o chamado de um objeto cancela junto, na mesma
 * transação, todo chamado que depende dele (direta ou indiretamente) e ainda não foi concluído; cada um ganha o evento
 * 'cancelada_cascata', perde os objetos que criou no inventário e avisa o cliente e o responsável (ou a Administradora)
 * por e-mail, sem o script. Supabase falso em memória (mudar_status_chamado e dependentes_em_cascata reescritas em JS).
 */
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
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves } from '../test/cripto-banco.js';
import { inventarioDeRegra } from '../test/inventario-regra.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import { emailDeCancelamentoEmCascata } from './tasks.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000a2'; // Analista da Administradora A (sem o aviso de chamado novo)
const CAIO = 'aaaaaaaa-3333-4000-8000-0000000000a3'; // Analista do cliente A (inglês)

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  paiB: { id: 2, uuid: PAI_B, nome: 'MSP B', email: 'b@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
  filhaB: { id: 4, uuid: FILHA_B, nome: 'Cliente B', email: 'b@filha', destinataria: false, empresaPai_uuid: PAI_B },
};
const token = {
  ...Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)])),
  beto: tokenDe(EMPRESAS.paiA, { id: BETO, perfil: 'analista' }),
  caio: tokenDe(EMPRESAS.filhaA, { id: CAIO, perfil: 'analista' }),
};

beforeEach(() => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  const a = inventarioDeRegra(PAI_A, 'MATRIZ');
  const b = inventarioDeRegra(PAI_B, 'MATRIZ');
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas),
      usuario({ id: BETO, empresa: PAI_A, email: 'beto@pai', senha: 'x', nome: 'Beto', email_tarefas: false }),
      usuario({ id: CAIO, empresa: FILHA_A, email: 'caio@filha', senha: 'x', nome: 'Caio', idioma: 'en' }),
    ],
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    interfaces: [...a.interfaces, ...b.interfaces],
    objetos: [...a.objetos, ...b.objetos],
    tasks: [],
  });
  esquecerConferencia();
  emails.length = 0;
});

afterEach(() => vi.restoreAllMocks());

const t = (body, tk = token.filhaA) => chamar(tasks, { body, token: tk });

async function pedirObjeto(nome) {
  const r = await t({
    type: 'createObjeto',
    formType: 'ip',
    nomeObj: nome,
    ip: '10.0.0.10',
    masc: '/32',
    localidade: 'MATRIZ',
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function pedirGrupo(nome, membros) {
  const r = await t({ type: 'createObjeto', formType: 'addressGroup', nomeObj: nome, membros, localidade: 'MATRIZ' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function pedirRegra(nome, { origem = 'all', destino = 'all' } = {}) {
  const r = await t({
    type: 'createRegra',
    nomeRegra: nome,
    interfaceOrigem: 'port1',
    interfaceDestino: 'port1',
    objetoorigem: origem,
    objetodestino: destino,
    porta: 'HTTPS',
    action: 'accept',
    localidade: 'MATRIZ',
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

const tarefa = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const assumir = (id, usuarioId = PAI_A) => {
  tarefa(id).responsavel_usuario = usuarioId;
};
const status = (taskId, novo, tk = token.paiA) => t({ type: 'updateStatus', taskId, status: novo }, tk);
const get = async (taskId, tk = token.paiA) => {
  const r = await t({ type: 'get', taskId }, tk);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.task;
};
const eventosDeDependencia = (id) =>
  db()
    .linhas('tarefa_mensagens')
    .filter((m) => m.tarefa_id === id && m.tipo === 'dependencia');
const avisos = () => emails.filter((e) => e.tipo === 'cancelamento_cascata');
const objetoDoChamado = (id) =>
  db()
    .linhas('objetos')
    .some((o) => o.tarefa_id === id);

describe('objeto → regra', () => {
  it('cancelar o objeto cancela a regra, com um evento cancelada_cascata e o e-mail sem script', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    assumir(regra.taskId, BETO);
    emails.length = 0;

    const r = await status(objeto.taskId, 'cancelado');
    expect(r.status).toBe(200);
    expect(r.body.canceladosEmCascata).toEqual([{ id: regra.taskId, numero: regra.numero, statusAnterior: 'aberto' }]);

    expect(tarefa(regra.taskId).status).toBe('cancelado');
    const evs = eventosDeDependencia(regra.taskId);
    expect(evs).toHaveLength(1);
    expect(evs[0]).toMatchObject({
      evento: 'cancelada_cascata',
      dependencia_tarefa_id: objeto.taskId,
      automatico: true,
      autor_papel: 'pai',
      texto: null,
    });
    // A conversa fica "nova" para o cliente (quem cancelou foi a Administradora).
    expect(tarefa(regra.taskId).ultima_msg_papel).toBe('pai');

    // O cliente (com o aviso de mensagens) e o responsável, cada um uma vez, no idioma de cada um.
    const lista = avisos();
    expect(lista.map((e) => e.to).sort()).toEqual(['a@filha', 'beto@pai', 'caio@filha']);
    for (const e of lista) {
      expect(e.html).not.toContain('config firewall');
      expect(e.html).not.toContain('<pre');
      expect(e.html).toContain(`/tarefas?chamado=${regra.taskId}`);
    }
    const pt = lista.find((e) => e.to === 'a@filha');
    expect(pt.subject).toBe(`Chamado #${regra.numero} cancelado`);
    expect(pt.html).toContain(
      `Cancelado automaticamente porque o chamado #${objeto.numero} (objeto SRV1), do qual este dependia, foi cancelado.`
    );
    const en = lista.find((e) => e.to === 'caio@filha');
    expect(en.subject).toBe(`Ticket #${regra.numero} canceled`);
    expect(en.html).toContain(
      `Canceled automatically because ticket #${objeto.numero} (object SRV1), which this one depended on, was canceled.`
    );

    // A conversa devolve o evento com o chamado referido (o front monta a frase).
    const conversa = await t({ type: 'mensagens', taskId: regra.taskId }, token.filhaA);
    expect(conversa.body.eventos.find((e) => e.tipo === 'dependencia')).toMatchObject({
      evento: 'cancelada_cascata',
      automatico: true,
      dependencia: { id: objeto.taskId, numero: objeto.numero, nome: 'SRV1', type: 'ip' },
    });
  });

  it('sem responsável: o cliente e os usuários da Administradora com o aviso de chamado novo', async () => {
    const objeto = await pedirObjeto('SRV1');
    await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    emails.length = 0;
    expect((await status(objeto.taskId, 'cancelado')).status).toBe(200);
    // Beto desligou o aviso de chamado novo; o proprietário da Administradora recebe.
    expect(
      avisos()
        .map((e) => e.to)
        .sort()
    ).toEqual(['a@filha', 'a@pai', 'caio@filha']);
  });

  it('responsável do lado do cliente não recebe duas vezes', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    assumir(regra.taskId, FILHA_A);
    emails.length = 0;
    await status(objeto.taskId, 'cancelado');
    expect(
      avisos()
        .map((e) => e.to)
        .sort()
    ).toEqual(['a@filha', 'caio@filha']);
  });

  it('reabrir o objeto não reabre a regra cancelada em cascata', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    await status(objeto.taskId, 'cancelado');
    expect((await status(objeto.taskId, 'em_andamento')).status).toBe(200);
    expect(tarefa(objeto.taskId).status).toBe('em_andamento');
    expect(tarefa(regra.taskId).status).toBe('cancelado');
    expect(eventosDeDependencia(regra.taskId)).toHaveLength(1);
  });

  it('o chamado cascateado não precisa de responsável; o objeto continua precisando (015)', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    const semResponsavel = await status(objeto.taskId, 'cancelado');
    expect(semResponsavel.status).toBe(422);
    expect(semResponsavel.body.code).toBe('sem_responsavel');
    expect(tarefa(regra.taskId).status).toBe('aberto');

    assumir(objeto.taskId);
    expect((await status(objeto.taskId, 'cancelado')).status).toBe(200);
    expect(tarefa(regra.taskId).responsavel_usuario ?? null).toBeNull();
    expect(tarefa(regra.taskId).status).toBe('cancelado');
  });
});

describe('cadeia objeto → grupo → regra', () => {
  async function cadeia() {
    const objeto = await pedirObjeto('SRV1');
    const grupo = await pedirGrupo('GRP1', 'SRV1, all');
    const regra = await pedirRegra('R-GRP1', { destino: 'GRP1' });
    for (const id of [objeto.taskId, grupo.taskId, regra.taskId]) assumir(id);
    return { objeto, grupo, regra };
  }

  it('cancelar o objeto cancela o grupo e a regra; o evento da regra aponta para o grupo; os objetos saem', async () => {
    const { objeto, grupo, regra } = await cadeia();
    expect(objetoDoChamado(objeto.taskId)).toBe(true);
    expect(objetoDoChamado(grupo.taskId)).toBe(true);

    const r = await status(objeto.taskId, 'cancelado');
    expect(r.status).toBe(200);
    expect(r.body.canceladosEmCascata.map((c) => c.id)).toEqual([grupo.taskId, regra.taskId]);

    expect(tarefa(grupo.taskId).status).toBe('cancelado');
    expect(tarefa(regra.taskId).status).toBe('cancelado');
    expect(eventosDeDependencia(grupo.taskId)).toEqual([
      expect.objectContaining({ evento: 'cancelada_cascata', dependencia_tarefa_id: objeto.taskId }),
    ]);
    expect(eventosDeDependencia(regra.taskId)).toEqual([
      expect.objectContaining({ evento: 'cancelada_cascata', dependencia_tarefa_id: grupo.taskId }),
    ]);
    expect(objetoDoChamado(objeto.taskId)).toBe(false);
    expect(objetoDoChamado(grupo.taskId)).toBe(false);

    // O e-mail da regra cita o grupo (o chamado do qual ela dependia direto).
    const daRegra = avisos().find((e) => e.to === 'a@filha' && e.subject.includes(`#${regra.numero} `));
    expect(daRegra.html).toContain(`o chamado #${grupo.numero} (objeto GRP1)`);
  });

  it('get devolve a cascata inteira, sem repetir quem depende do objeto e do grupo', async () => {
    const { objeto, grupo, regra } = await cadeia();
    const ambos = await pedirRegra('R-AMBOS', { origem: 'SRV1', destino: 'GRP1' });
    for (const tk of [token.paiA, token.beto, token.filhaA, token.caio]) {
      const detalhe = await get(objeto.taskId, tk);
      expect(detalhe.cascata).toEqual([
        { id: grupo.taskId, numero: grupo.numero, nome: 'GRP1', type: 'addressGroup' },
        { id: regra.taskId, numero: regra.numero, nome: 'R-GRP1', type: 'regrafw' },
        { id: ambos.taskId, numero: ambos.numero, nome: 'R-AMBOS', type: 'regrafw' },
      ]);
    }
    expect((await get(grupo.taskId)).cascata.map((c) => c.id)).toEqual([regra.taskId, ambos.taskId]);
    expect((await get(regra.taskId)).cascata).toEqual([]);

    // A regra que depende dos dois é cancelada uma vez, com um evento (via o de menor número: o objeto).
    await status(objeto.taskId, 'cancelado');
    expect(eventosDeDependencia(ambos.taskId)).toEqual([
      expect.objectContaining({ evento: 'cancelada_cascata', dependencia_tarefa_id: objeto.taskId }),
    ]);
  });

  it('get: cascata vazia em chamado concluído ou cancelado', async () => {
    const { objeto } = await cadeia();
    await status(objeto.taskId, 'concluido');
    expect((await get(objeto.taskId)).cascata).toEqual([]);
    const outro = await pedirObjeto('SRV2');
    await pedirRegra('R-SRV2', { destino: 'SRV2' });
    assumir(outro.taskId);
    expect((await get(outro.taskId)).cascata).toHaveLength(1);
    await status(outro.taskId, 'cancelado');
    expect((await get(outro.taskId)).cascata).toEqual([]);
  });
});

describe('o que não muda', () => {
  it('dependente concluído não muda e não propaga; dependente já cancelado não ganha evento', async () => {
    const objeto = await pedirObjeto('SRV1');
    const grupo = await pedirGrupo('GRP1', 'SRV1, all');
    const regra = await pedirRegra('R-GRP1', { destino: 'GRP1' });
    const outra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    for (const id of [objeto.taskId, grupo.taskId, regra.taskId, outra.taskId]) assumir(id);

    // Objeto e grupo concluídos; o objeto reaberto; a outra regra cancelada antes.
    await status(objeto.taskId, 'concluido');
    expect((await status(grupo.taskId, 'concluido')).status).toBe(200);
    await status(objeto.taskId, 'em_andamento');
    await status(outra.taskId, 'cancelado');

    expect((await get(objeto.taskId)).cascata).toEqual([]);
    const r = await status(objeto.taskId, 'cancelado');
    expect(r.body.canceladosEmCascata).toEqual([]);
    expect(tarefa(grupo.taskId).status).toBe('concluido');
    expect(tarefa(regra.taskId).status).toBe('aberto');
    expect(eventosDeDependencia(regra.taskId).filter((e) => e.evento === 'cancelada_cascata')).toEqual([]);
    expect(eventosDeDependencia(outra.taskId).filter((e) => e.evento === 'cancelada_cascata')).toEqual([]);
    expect(avisos()).toEqual([]);
  });
});

describe('pela API, por quem pode', () => {
  it('o Admin do cliente cancelando o objeto faz a mesma cascata (conversa nova para a Administradora)', async () => {
    const objeto = await pedirObjeto('SRV1');
    const grupo = await pedirGrupo('GRP1', 'SRV1, all');
    const regra = await pedirRegra('R-GRP1', { destino: 'GRP1' });
    assumir(objeto.taskId, FILHA_A);

    const r = await status(objeto.taskId, 'cancelado', token.filhaA);
    expect(r.status).toBe(200);
    expect(tarefa(grupo.taskId).status).toBe('cancelado');
    expect(tarefa(regra.taskId).status).toBe('cancelado');
    expect(eventosDeDependencia(regra.taskId)).toEqual([
      expect.objectContaining({
        evento: 'cancelada_cascata',
        autor_papel: 'filha',
        dependencia_tarefa_id: grupo.taskId,
      }),
    ]);
    expect(tarefa(regra.taskId).ultima_msg_papel).toBe('filha');
    expect(objetoDoChamado(grupo.taskId)).toBe(false);
  });

  it('o Analista do cliente não cancela (403); chamado de outra empresa: 404 e nada muda', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    expect((await status(objeto.taskId, 'cancelado', token.caio)).status).toBe(403);
    expect((await status(objeto.taskId, 'cancelado', token.paiB)).status).toBe(404);
    expect((await status(objeto.taskId, 'cancelado', token.filhaB)).status).toBe(404);
    expect((await t({ type: 'get', taskId: objeto.taskId }, token.paiB)).status).toBe(404);
    expect(tarefa(objeto.taskId).status).toBe('aberto');
    expect(tarefa(regra.taskId).status).toBe('aberto');
  });

  it('o Analista da Administradora cancela com a cascata', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId, BETO);
    expect((await status(objeto.taskId, 'cancelado', token.beto)).status).toBe(200);
    expect(tarefa(regra.taskId).status).toBe('cancelado');
    expect(eventosDeDependencia(regra.taskId)[0]).toMatchObject({ autor_usuario: BETO });
  });
});

describe('emailDeCancelamentoEmCascata', () => {
  it('escapa nome e objeto e não leva o script', () => {
    const e = emailDeCancelamentoEmCascata('pt-BR', {
      tarefa: { id: 7, numero: 12, nome: '<b>R</b>' },
      via: { numero: 10, nome: 'a"<x>' },
    });
    expect(e.subject).toBe('Chamado #12 cancelado');
    expect(e.html).not.toContain('<b>R</b>');
    expect(e.html).toContain('&lt;b&gt;R&lt;/b&gt;');
    expect(e.html).toContain('a&quot;&lt;x&gt;');
    expect(e.text).toContain('/tarefas?chamado=7');
  });
});
