/*
 * T1, fase 3: criar objeto sem sair da regra (item 2 e testes 5.2 da especificação), lado do servidor. O painel Novo
 * objeto usa o mesmo createObjeto de Enviar objeto; a regra enviada com esse objeto grava a dependência (fase 2): dois
 * chamados vinculados. `objetos.list` devolve `pendente: { tarefaId, numero, status }` nos objetos de chamado não
 * concluído, para o selo "Pendente – chamado #N".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { banco } = vi.hoisted(() => ({ banco: { atual: null } }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmails: vi.fn(async (lista) => ({ ids: lista.map(() => 'falso-id') })),
  enviarEmail: vi.fn(async () => ({ id: 'falso-id' })),
}));

import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves } from '../test/cripto-banco.js';
import { inventarioDeRegra } from '../test/inventario-regra.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import tasks from '../../api/tasks.js';
import objetos from '../../api/objetos.js';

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

beforeEach(() => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  const a = inventarioDeRegra(PAI_A, 'MATRIZ');
  const b = inventarioDeRegra(PAI_B, 'MATRIZ');
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    interfaces: [...a.interfaces, ...b.interfaces],
    objetos: [...a.objetos, ...b.objetos],
    tasks: [],
  });
  esquecerConferencia();
});

const t = (body, tk = token.filhaA) => chamar(tasks, { body, token: tk });
const listarObjetos = async (tk = token.filhaA) => {
  const r = await chamar(objetos, { body: { type: 'list', localidade: 'MATRIZ' }, token: tk });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const doInventario = (lista, nome) => lista.find((o) => o.nome === nome);
const assumir = (id) => {
  db()
    .linhas('tasks')
    .find((x) => x.id === id).responsavel_usuario = PAI_A;
};

/** O que o painel manda: o mesmo payload de Enviar objeto (serviço TCP 8443). */
async function servicoPeloPainel(nome = 'WEB-8443') {
  const r = await t({
    type: 'createObjeto',
    formType: 'servico',
    nomeObj: nome,
    protocolo: 'TCP',
    portas: '8443',
    localidade: 'MATRIZ',
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function regraCom({ origem = 'all', destino = 'all', porta = 'HTTPS', nome = 'R-PAINEL' } = {}) {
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

describe('painel Novo objeto: dois chamados vinculados', () => {
  it('objeto pelo painel + regra com ele = dois chamados, a dependência e os números na resposta', async () => {
    const objeto = await servicoPeloPainel();
    expect(objeto).toMatchObject({ numero: 1, bloqueado: false, dependencias: [] });

    // O objeto já aparece no inventário, pendente (o painel o seleciona no campo com o selo).
    expect(doInventario(await listarObjetos(), 'WEB-8443')).toEqual({
      nome: 'WEB-8443',
      info: 'TCP 8443',
      categoria: 'servico',
      pendente: { tarefaId: objeto.taskId, numero: objeto.numero, status: 'aberto' },
    });

    const regra = await regraCom({ porta: 'HTTPS,WEB-8443' });
    expect(regra.numero).toBe(2);
    expect(regra.bloqueado).toBe(true);
    // Só id e número (o toast: "Ela fica bloqueada até o chamado #1 ser concluído.").
    expect(regra.dependencias).toEqual([{ id: objeto.taskId, numero: objeto.numero }]);

    const chamados = db().linhas('tasks');
    expect(chamados.map((x) => x.type).sort()).toEqual(['regrafw', 'servico']);
    expect(db().linhas('tarefa_dependencias')).toEqual([
      expect.objectContaining({ tarefa_id: regra.taskId, depende_de: objeto.taskId }),
    ]);
  });

  it('regra sem objeto pendente: dependencias vazia', async () => {
    const regra = await regraCom();
    expect(regra).toMatchObject({ bloqueado: false, dependencias: [] });
  });

  it('desistir da regra: o chamado do objeto fica sozinho, sem dependência', async () => {
    const objeto = await servicoPeloPainel();
    expect(db().linhas('tasks')).toHaveLength(1);
    expect(db().linhas('tarefa_dependencias') ?? []).toEqual([]);
    expect(objeto.bloqueado).toBe(false);
  });
});

describe('objetos.list: pendente', () => {
  it('só nos objetos de chamado não concluído; importados e concluídos sem pendente', async () => {
    const objeto = await servicoPeloPainel();
    const endereco = await t({
      type: 'createObjeto',
      formType: 'ip',
      nomeObj: 'SRV-NOVO',
      ip: '10.0.0.10',
      masc: '/32',
      localidade: 'MATRIZ',
    });
    expect(endereco.status).toBe(200);

    let lista = await listarObjetos();
    expect(doInventario(lista, 'all')).not.toHaveProperty('pendente');
    expect(doInventario(lista, 'HTTPS')).not.toHaveProperty('pendente');
    expect(doInventario(lista, 'SRV-NOVO').pendente).toEqual({
      tarefaId: endereco.body.taskId,
      numero: endereco.body.numero,
      status: 'aberto',
    });

    // Em andamento continua pendente, com o status novo.
    assumir(objeto.taskId);
    expect((await t({ type: 'updateStatus', taskId: objeto.taskId, status: 'em_andamento' }, token.paiA)).status).toBe(
      200
    );
    lista = await listarObjetos();
    expect(doInventario(lista, 'WEB-8443').pendente).toMatchObject({ status: 'em_andamento' });

    // Concluído: o objeto fica no inventário, sem o selo.
    expect((await t({ type: 'updateStatus', taskId: objeto.taskId, status: 'concluido' }, token.paiA)).status).toBe(200);
    lista = await listarObjetos();
    expect(doInventario(lista, 'WEB-8443')).toBeDefined();
    expect(doInventario(lista, 'WEB-8443')).not.toHaveProperty('pendente');
  });

  it('uma consulta a tasks para a lista inteira (sem N+1), e a Pai vê o mesmo selo', async () => {
    await servicoPeloPainel('S1');
    await servicoPeloPainel('S2');
    await servicoPeloPainel('S3');
    db().log.length = 0;
    const lista = await listarObjetos(token.paiA);
    expect(lista.filter((o) => o.pendente)).toHaveLength(3);
    expect(db().log.filter((l) => l.tabela === 'tasks')).toHaveLength(1);
  });

  it('sem objetos de chamado: nenhuma consulta a tasks', async () => {
    db().log.length = 0;
    const lista = await listarObjetos();
    expect(lista.some((o) => o.pendente)).toBe(false);
    expect(db().log.filter((l) => l.tabela === 'tasks')).toHaveLength(0);
  });
});
