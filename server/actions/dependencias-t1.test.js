/*
 * T1, fase 2: bloqueio por dependência de objeto pendente (item 3 e testes 5.3 da especificação). Um chamado de regra ou
 * de grupo que usa um objeto pedido pelo iSendIt e ainda não concluído fica bloqueado: sem script (get, e-mail), sem
 * "Concluído"; concluir o objeto desbloqueia (evento + e-mail), cancelar cancela a regra junto (021; a cascata completa está
 * em cancelamento-cascata.test.js) e pedir de novo o mesmo nome religa os chamados antigos em aguardando_cliente. Supabase falso em memória (criar_chamado e mudar_status_chamado da 018 reescritas em JS).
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
import { criptoPadrao, esquecerConferencia } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves } from '../test/cripto-banco.js';
import { inventarioDeRegra } from '../test/inventario-regra.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import { backfillDependencias } from '../../scripts/cripto.mjs';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const PAI_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const FILHA_B = 'bbbbbbbb-1111-4000-8000-0000000000b1';
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000a2'; // Analista da Administradora A
const CAIO = 'aaaaaaaa-3333-4000-8000-0000000000a3'; // Analista do cliente A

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
      usuario({ id: CAIO, empresa: FILHA_A, email: 'caio@filha', senha: 'x', nome: 'Caio' }),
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

async function pedirObjeto(nome, extra = {}) {
  const r = await t({
    type: 'createObjeto',
    formType: 'ip',
    nomeObj: nome,
    ip: '10.0.0.10',
    masc: '/32',
    localidade: 'MATRIZ',
    ...extra,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function pedirRegra(nome, { origem = 'all', destino = 'all', porta = 'HTTPS' } = {}) {
  const r = await t({
    type: 'createRegra',
    nomeRegra: nome,
    interfaceOrigem: 'port1',
    interfaceDestino: 'port1',
    objetoorigem: origem,
    objetodestino: destino,
    porta,
    action: 'accept',
    localidade: 'MATRIZ',
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

/** Responsável direto no banco (o status só muda com responsável, 015). */
const assumir = (id, usuarioId = PAI_A) => {
  db()
    .linhas('tasks')
    .find((x) => x.id === id).responsavel_usuario = usuarioId;
};
const status = (taskId, novo, tk = token.paiA, comentario) =>
  t({ type: 'updateStatus', taskId, status: novo, ...(comentario ? { comentario } : {}) }, tk);
const get = async (taskId, tk = token.paiA) => {
  const r = await t({ type: 'get', taskId }, tk);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.task;
};
const tarefa = (id) =>
  db()
    .linhas('tasks')
    .find((x) => x.id === id);
const eventos = (id) =>
  db()
    .linhas('tarefa_mensagens')
    .filter((m) => m.tarefa_id === id);
const emailsDoTipo = (tipo) => emails.filter((e) => e.tipo === tipo);

/** Objeto SRV1 pedido e uma regra que o usa como destino. */
async function regraComObjetoPendente() {
  const objeto = await pedirObjeto('SRV1');
  const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
  assumir(objeto.taskId);
  assumir(regra.taskId);
  return { objeto, regra };
}

describe('regra que usa objeto pendente: bloqueada', () => {
  it('get não devolve o script para nenhum papel ou perfil; devolve bloqueado e as dependências', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    expect(regra.bloqueado).toBe(true);
    expect(db().linhas('tarefa_dependencias')).toEqual([
      expect.objectContaining({ tarefa_id: regra.taskId, depende_de: objeto.taskId }),
    ]);

    for (const tk of [token.paiA, token.beto, token.filhaA, token.caio]) {
      const r = await t({ type: 'get', taskId: regra.taskId }, tk);
      expect(r.status).toBe(200);
      expect(r.body.task).not.toHaveProperty('script');
      expect(r.body.task).not.toHaveProperty('script_formato');
      expect(JSON.stringify(r.body)).not.toContain('config firewall policy');
      expect(r.body.task.bloqueado).toBe(true);
      expect(r.body.task.dependencias).toEqual([
        { id: objeto.taskId, numero: objeto.numero, nome: 'SRV1', type: 'ip', status: 'aberto' },
      ]);
      expect(r.body.task).not.toHaveProperty('dependentes');
    }

    // O chamado do objeto: sem dependências, com o script (quem vê script) e a lista de quem espera por ele.
    const obj = await get(objeto.taskId);
    expect(obj.bloqueado).toBe(false);
    expect(obj.dependencias).toEqual([]);
    expect(obj.script).toContain('config firewall address');
    expect(obj.dependentes).toEqual([
      { id: regra.taskId, numero: regra.numero, nome: 'R-SRV1', type: 'regrafw', status: 'aberto' },
    ]);
  });

  it('list marca bloqueado por item, sem N+1 (uma leitura de dependências para a página)', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    const livre = await pedirRegra('R-LIVRE');
    db().log.length = 0;
    const r = await t({ type: 'list' }, token.paiA);
    expect(r.status).toBe(200);
    const porId = Object.fromEntries(r.body.tasks.map((x) => [x.id, x.bloqueado]));
    expect(porId).toEqual({ [objeto.taskId]: false, [regra.taskId]: true, [livre.taskId]: false });
    expect(db().log.filter((l) => l.tabela === 'tarefa_dependencias')).toHaveLength(1);
    // A Filha vê o mesmo cadeado.
    const f = await t({ type: 'list' }, token.filhaA);
    expect(f.body.tasks.find((x) => x.id === regra.taskId).bloqueado).toBe(true);
  });

  it('regra sem objeto pendente: sem dependências e com o script', async () => {
    const regra = await pedirRegra('R-LIVRE');
    expect(regra.bloqueado).toBe(false);
    const r = await get(regra.taskId);
    expect(r.bloqueado).toBe(false);
    expect(r.dependencias).toEqual([]);
    expect(r.script).toContain('config firewall policy');
    expect(r.script_formato).toBe('texto');
  });

  it('usuários, grupos e interfaces nunca geram dependência; serviços pedidos geram', async () => {
    const servico = await t({
      type: 'createObjeto',
      formType: 'servico',
      nomeObj: 'APP-8443',
      protocolo: 'TCP',
      portas: '8443',
      localidade: 'MATRIZ',
    });
    expect(servico.status).toBe(200);
    const regra = await pedirRegra('R-APP', { porta: 'APP-8443' });
    expect((await get(regra.taskId)).dependencias.map((d) => d.id)).toEqual([servico.body.taskId]);
  });

  it('updateStatus para concluido: 409 dependencia_pendente para a Administradora e o Admin do cliente; os outros passam', async () => {
    const { regra } = await regraComObjetoPendente();
    for (const tk of [token.paiA, token.filhaA]) {
      const r = await status(regra.taskId, 'concluido', tk);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('dependencia_pendente');
      expect(tarefa(regra.taskId).status).toBe('aberto');
    }
    expect((await status(regra.taskId, 'em_andamento')).status).toBe(200);
    expect((await status(regra.taskId, 'aguardando_cliente', token.paiA, 'confira')).status).toBe(200);
    expect((await status(regra.taskId, 'cancelado', token.filhaA)).status).toBe(200);
    expect(tarefa(regra.taskId).status).toBe('cancelado');
  });

  it('o e-mail de chamado novo bloqueado vai sem o script, com a frase e o link do chamado do objeto', async () => {
    const objeto = await pedirObjeto('SRV1');
    const emailObjeto = emails.at(-1);
    expect(emailObjeto.html).toContain('config firewall address');
    emails.length = 0;

    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    const [email] = emailsDoTipo('nova_tarefa');
    expect(email.html).not.toContain('config firewall policy');
    expect(email.html).not.toContain('set name');
    expect(email.html).not.toContain('<pre');
    expect(email.html).toContain(`/tarefas?chamado=${objeto.taskId}"`);
    expect(email.html).toContain(`#${objeto.numero}</a>`);
    expect(email.html).toContain('<strong>SRV1</strong>');
    expect(email.html).toContain('Conclua-o antes de aplicar esta regra.');
    expect(regra.bloqueado).toBe(true);
  });

  it('chamado de outra empresa: 404 (nada de dependências nem script)', async () => {
    const { regra } = await regraComObjetoPendente();
    const r = await t({ type: 'get', taskId: regra.taskId }, token.paiB);
    expect(r.status).toBe(404);
    expect((await status(regra.taskId, 'concluido', token.paiB)).status).toBe(404);
  });
});

describe('conclusão do objeto: desbloqueio automático', () => {
  it('desbloqueia a regra, grava o evento e avisa o responsável', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    assumir(regra.taskId, BETO);
    emails.length = 0;

    const r = await status(objeto.taskId, 'concluido');
    expect(r.status).toBe(200);

    const ev = eventos(regra.taskId).find((e) => e.tipo === 'dependencia');
    expect(ev).toMatchObject({ evento: 'desbloqueada', dependencia_tarefa_id: objeto.taskId, automatico: true });

    const depois = await get(regra.taskId);
    expect(depois.bloqueado).toBe(false);
    expect(depois.dependencias[0].status).toBe('concluido');
    expect(depois.script).toContain('config firewall policy');

    const avisos = emailsDoTipo('desbloqueio');
    expect(avisos.map((e) => e.to)).toEqual(['beto@pai']);
    expect(avisos[0].subject).toContain(`#${regra.numero}`);
    expect(avisos[0].html).toContain(`/tarefas?chamado=${regra.taskId}`);
    expect(avisos[0].html).not.toContain('config firewall policy');

    // A conversa traz o evento com o chamado referido (o front monta a frase).
    const conversa = await t({ type: 'mensagens', taskId: regra.taskId }, token.filhaA);
    const evento = conversa.body.eventos.find((e) => e.tipo === 'dependencia');
    expect(evento).toMatchObject({
      evento: 'desbloqueada',
      dependencia: { id: objeto.taskId, numero: objeto.numero, nome: 'SRV1', type: 'ip' },
    });

    // Agora a regra pode ser concluída.
    expect((await status(regra.taskId, 'concluido')).status).toBe(200);
  });

  it('sem responsável: avisa os usuários da Administradora com o aviso de chamado novo', async () => {
    const objeto = await pedirObjeto('SRV1');
    const regra = await pedirRegra('R-SRV1', { destino: 'SRV1' });
    assumir(objeto.taskId);
    emails.length = 0;
    expect((await status(objeto.taskId, 'concluido')).status).toBe(200);
    // O proprietário (email_tarefas ligado); Beto desligou o aviso de chamado novo.
    expect(emailsDoTipo('desbloqueio').map((e) => e.to)).toEqual(['a@pai']);
    expect(emailsDoTipo('desbloqueio')[0].html).toContain(`/tarefas?chamado=${regra.taskId}`);
  });

  it('reabrir o objeto concluído volta a bloquear; um dependente já concluído não muda', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    const outra = await pedirRegra('R-SRV1-B', { origem: 'SRV1' });
    assumir(outra.taskId);
    await status(objeto.taskId, 'concluido');
    expect((await status(outra.taskId, 'concluido')).status).toBe(200);

    expect((await status(objeto.taskId, 'em_andamento')).status).toBe(200);
    expect((await get(regra.taskId)).bloqueado).toBe(true);
    expect(tarefa(outra.taskId).status).toBe('concluido');
  });
});

describe('dependência em cadeia', () => {
  it('grupo com membro pendente bloqueado; regra com o grupo bloqueada; a cadeia se resolve em ordem', async () => {
    const membro = await pedirObjeto('SRV1');
    const grupo = await t({
      type: 'createObjeto',
      formType: 'addressGroup',
      nomeObj: 'GRP1',
      membros: 'SRV1, all',
      localidade: 'MATRIZ',
    });
    expect(grupo.status).toBe(200);
    expect(grupo.body.bloqueado).toBe(true);
    const regra = await pedirRegra('R-GRP1', { destino: 'GRP1' });
    for (const id of [membro.taskId, grupo.body.taskId, regra.taskId]) assumir(id);

    expect((await get(grupo.body.taskId)).dependencias.map((d) => d.id)).toEqual([membro.taskId]);
    expect((await get(grupo.body.taskId)).script).toBeUndefined();
    // A regra depende só do grupo (nada transitivo).
    expect((await get(regra.taskId)).dependencias.map((d) => d.id)).toEqual([grupo.body.taskId]);

    // O e-mail do grupo também sai sem o script, com "este grupo".
    const emailGrupo = emails.find((e) => e.subject.includes(`#${grupo.body.numero} `));
    expect(emailGrupo.html).not.toContain('config firewall addrgrp');
    expect(emailGrupo.html).toContain('Conclua-o antes de aplicar este grupo.');

    // O grupo não conclui antes do membro.
    expect((await status(grupo.body.taskId, 'concluido')).body.code).toBe('dependencia_pendente');

    await status(membro.taskId, 'concluido');
    expect((await get(grupo.body.taskId)).bloqueado).toBe(false);
    expect((await get(regra.taskId)).bloqueado).toBe(true);

    expect((await status(grupo.body.taskId, 'concluido')).status).toBe(200);
    const r = await get(regra.taskId);
    expect(r.bloqueado).toBe(false);
    expect(r.script).toContain('set dstaddr "GRP1"');
  });
});

describe('cancelamento do objeto e religação', () => {
  it('021: a regra é cancelada junto (cascata), com o evento cancelada_cascata, e o objeto sai do inventário', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    emails.length = 0;
    expect((await status(objeto.taskId, 'cancelado')).status).toBe(200);

    // Antes (018) ia para aguardando_cliente; desde a 021, cancelada em cascata.
    expect(tarefa(regra.taskId).status).toBe('cancelado');
    const evs = eventos(regra.taskId);
    expect(evs.filter((e) => e.tipo === 'status')).toEqual([]);
    expect(evs.filter((e) => e.tipo === 'dependencia')).toEqual([
      expect.objectContaining({ evento: 'cancelada_cascata', dependencia_tarefa_id: objeto.taskId, automatico: true }),
    ]);
    const r = await get(regra.taskId);
    expect(r.bloqueado).toBe(true);
    expect(r.script).toBeUndefined();
    expect(r.dependencias[0].status).toBe('cancelado');
    expect(
      db()
        .linhas('objetos')
        .some((o) => o.tarefa_id === objeto.taskId)
    ).toBe(false);
    // O aviso agora é o do cancelamento em cascata (não o de aguardando_cliente).
    expect(emailsDoTipo('conversa')).toEqual([]);
    expect(emailsDoTipo('cancelamento_cascata').map((e) => e.to)).toEqual(
      expect.arrayContaining(['a@filha', 'caio@filha'])
    );
  });

  /**
   * O cenário de antes da 021: o objeto cancelado e a regra em aguardando_cliente (o que a 018 fazia). Montado direto no
   * banco falso: a religação continua valendo para esses chamados antigos.
   */
  async function cenarioAntigoAguardando() {
    const { objeto, regra } = await regraComObjetoPendente();
    tarefa(objeto.taskId).status = 'cancelado';
    db().tabelas.objetos = db()
      .linhas('objetos')
      .filter((o) => o.tarefa_id !== objeto.taskId);
    tarefa(regra.taskId).status = 'aguardando_cliente';
    return { objeto, regra };
  }

  it('pedir de novo o mesmo nome (outra caixa) religa, volta a em_andamento, e concluir o novo desbloqueia', async () => {
    const { regra } = await cenarioAntigoAguardando();

    const novo = await pedirObjeto('srv1');
    expect(tarefa(regra.taskId).status).toBe('em_andamento');
    expect(db().linhas('tarefa_dependencias')).toEqual([
      expect.objectContaining({ tarefa_id: regra.taskId, depende_de: novo.taskId }),
    ]);
    const religada = eventos(regra.taskId).find((e) => e.evento === 'religada');
    expect(religada).toMatchObject({ tipo: 'dependencia', dependencia_tarefa_id: novo.taskId });
    expect(
      eventos(regra.taskId)
        .filter((e) => e.tipo === 'status')
        .at(-1)
    ).toMatchObject({
      status_anterior: 'aguardando_cliente',
      status_novo: 'em_andamento',
      automatico: true,
    });
    expect((await get(regra.taskId)).dependencias).toEqual([
      expect.objectContaining({ id: novo.taskId, nome: 'srv1', status: 'aberto' }),
    ]);

    assumir(novo.taskId);
    await status(novo.taskId, 'concluido');
    expect((await get(regra.taskId)).bloqueado).toBe(false);
  });

  it('outro espaço de nomes não religa (um serviço com o nome do endereço cancelado)', async () => {
    const { objeto, regra } = await cenarioAntigoAguardando();
    const servico = await t({
      type: 'createObjeto',
      formType: 'servico',
      nomeObj: 'SRV1',
      protocolo: 'TCP',
      portas: '81',
      localidade: 'MATRIZ',
    });
    expect(servico.status).toBe(200);
    expect(tarefa(regra.taskId).status).toBe('aguardando_cliente');
    expect((await get(regra.taskId)).dependencias[0].id).toBe(objeto.taskId);
  });
});

describe('apagar', () => {
  it('objeto com dependentes: 409 tem_dependentes; apagar o dependente leva as dependências', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    const r = await t({ type: 'delete', taskId: objeto.taskId }, token.paiA);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('tem_dependentes');
    expect(tarefa(objeto.taskId)).toBeDefined();

    expect((await t({ type: 'delete', taskId: regra.taskId }, token.paiA)).status).toBe(200);
    expect(db().linhas('tarefa_dependencias')).toEqual([]);
    expect((await t({ type: 'delete', taskId: objeto.taskId }, token.paiA)).status).toBe(200);
  });
});

describe('npm run cripto -- dependencias (backfill)', () => {
  it('dry-run não grava; --aplicar grava uma vez só; nunca devolve nomes', async () => {
    const { objeto, regra } = await regraComObjetoPendente();
    const concluido = await pedirObjeto('SRV2');
    assumir(concluido.taskId);
    await status(concluido.taskId, 'concluido');
    await pedirRegra('R-SRV2', { origem: 'SRV2' }); // objeto concluído: nada a gravar
    // Os chamados de antes da 018 não têm dependências.
    db().tabelas.tarefa_dependencias = [];

    const ctx = { supabase: db(), cripto: criptoPadrao, lote: 2 };
    const previa = await backfillDependencias(ctx);
    expect(previa.novas).toEqual([
      { tarefaId: regra.taskId, tarefa: regra.numero, dependeDe: objeto.numero, dependeDeId: objeto.taskId },
    ]);
    expect(previa.gravadas).toBe(0);
    expect(db().linhas('tarefa_dependencias')).toEqual([]);
    expect(JSON.stringify(previa)).not.toContain('SRV');

    const aplicado = await backfillDependencias({ ...ctx, aplicar: true });
    expect(aplicado.gravadas).toBe(1);
    expect(db().linhas('tarefa_dependencias')).toEqual([
      expect.objectContaining({ tarefa_id: regra.taskId, depende_de: objeto.taskId }),
    ]);
    const deNovo = await backfillDependencias({ ...ctx, aplicar: true });
    expect(deNovo.novas).toEqual([]);
    expect(deNovo.gravadas).toBe(0);
    expect((await get(regra.taskId)).bloqueado).toBe(true);
  });
});
