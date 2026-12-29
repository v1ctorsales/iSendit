/*
 * Pedir com IA, fase 1 (025): ligar e desligar por cliente, o `me` dos dois papéis e o selo e o pedido original nos
 * chamados. Supabase falso; o provedor é falso (nenhuma chamada externa).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, ia } = vi.hoisted(() => ({ banco: { atual: null }, ia: { provedor: null } }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../ia/provedor.js', () => ({ provedorAtivo: () => ia.provedor }));

import { cifrarLinha } from '../campos-cifrados.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import account from '../../api/account.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;
const PROVEDOR = { id: 'groq', nome: 'Groq', modelo: 'modelo-x' };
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
const analista = usuario({
  id: 'aaaaaaaa-9999-4000-8000-0000000000a9',
  empresa: PAI_A,
  nome: 'Ana',
  email: 'ana@pai',
  perfil: 'analista',
});
const token = {
  ...Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)])),
  analista: tokenDe(EMPRESAS.paiA, analista),
};
const PEDIDO = 'Preciso liberar o <b>ERP</b>\npara a filial';
const chamado = (id, extra = {}) => ({
  id,
  created_at: `2026-12-0${id}T10:00:00+00:00`,
  numero: id,
  type: 'regrafw',
  nome: `REGRA-${id}`,
  localidade: 'MATRIZ',
  status: 'aberto',
  empresa_origem: 'Cliente A',
  empresa_origem_uuid: FILHA_A,
  empresa_destino_uuid: PAI_A,
  ...extra,
});

beforeEach(() => {
  ia.provedor = PROVEDOR;
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x' }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [...proprietariosDe(empresas), analista],
    localidades: [],
    tasks: [
      chamado(1),
      chamado(2, { criada_com_ia: true, ...cifrarLinha('tasks', { ia_pedido: PEDIDO }) }),
      chamado(3, { criada_com_ia: false, ia_pedido: null }),
    ],
  });
});
afterEach(() => vi.restoreAllMocks());

const conta = (body, tk = token.paiA, headers) => chamar(account, { body, token: tk, headers });
const definir = (ativa, tk, uuid = FILHA_A) => conta({ type: 'setClienteIa', uuid, ativa }, tk);
const empresa = (uuid) =>
  db()
    .linhas('empresas')
    .find((e) => e.uuid === uuid);
const cliente = async () => (await conta({ type: 'listClientes' })).body.find((c) => c.uuid === FILHA_A);

describe('setClienteIa', () => {
  it('nasce desligado; ligar grava quando e quem; desligar mantém o registro', async () => {
    expect(await cliente()).toMatchObject({ iaAtiva: false, iaAtivadaEm: null });

    const r = await definir(true);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      cliente: { uuid: FILHA_A, iaAtiva: true, iaAtivadaEm: expect.any(String) },
      message: 'Pedir com IA ligado para Cliente A.',
    });
    // O proprietário tem o id da empresa.
    expect(empresa(FILHA_A)).toMatchObject({ ia_ativa: true, ia_ativada_por: PAI_A });
    const { iaAtivadaEm } = await cliente();
    expect(iaAtivadaEm).toBe(r.body.cliente.iaAtivadaEm);

    const d = await definir(false);
    expect(d.body.message).toBe('Pedir com IA desligado para Cliente A.');
    expect(empresa(FILHA_A)).toMatchObject({ ia_ativa: false, ia_ativada_em: iaAtivadaEm, ia_ativada_por: PAI_A });
    expect(empresa(FILHA_B).ia_ativa).toBeUndefined();
  });

  it('a resposta de updateCliente não desliga o selo na lista', async () => {
    await definir(true);
    const r = await conta({ type: 'updateCliente', uuid: FILHA_A, nome: 'Novo' });
    expect(r.body.cliente).toMatchObject({ nome: 'Novo', iaAtiva: true, iaAtivadaEm: expect.any(String) });
  });

  it('cliente e Analista = 403; de outra Administradora ou uma Administradora = 404; nada muda', async () => {
    const antes = JSON.stringify(db().linhas('empresas'));
    expect(await definir(true, token.filhaA)).toMatchObject({ status: 403, body: { code: 'papel' } });
    expect(await definir(true, token.analista)).toMatchObject({ status: 403, body: { code: 'perfil' } });
    expect((await definir(true, token.paiB)).status).toBe(404);
    expect((await definir(true, token.paiA, PAI_B)).status).toBe(404);
    expect((await definir('sim')).status).toBe(400);
    expect(JSON.stringify(db().linhas('empresas'))).toBe(antes);
  });

  it('sem provedor: ligar = 409 ia_indisponivel (nos dois idiomas); desligar funciona', async () => {
    await definir(true);
    ia.provedor = null;
    expect(await definir(true)).toMatchObject({ status: 409, body: { code: 'ia_indisponivel' } });
    const en = await conta({ type: 'setClienteIa', uuid: FILHA_A, ativa: true }, token.paiA, { 'x-idioma': 'en' });
    expect(en.body.message).toBe('Request with AI is not available yet.');
    expect((await definir(false)).status).toBe(200);
    expect(empresa(FILHA_A).ia_ativa).toBe(false);
  });
});

describe('me', () => {
  it('Administradora: disponível e o nome do provedor', async () => {
    expect((await conta({ type: 'me' })).body.ia).toEqual({ disponivel: true, provedor: 'Groq' });
    ia.provedor = null;
    expect((await conta({ type: 'me' })).body.ia).toEqual({ disponivel: false, provedor: null });
  });

  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [false, false, false],
  ])('cliente: provedor %s e ligado %s → ativa %s, sem dizer o provedor', async (comProvedor, ligado, ativa) => {
    ia.provedor = comProvedor ? PROVEDOR : null;
    empresa(FILHA_A).ia_ativa = ligado;
    expect((await conta({ type: 'me' }, token.filhaA)).body.ia).toEqual({ ativa });
  });
});

describe('chamados', () => {
  const chamadoDe = async (taskId, tk) => (await chamar(tasks, { body: { type: 'get', taskId }, token: tk })).body.task;

  it.each(['paiA', 'filhaA'])('%s: selo na lista (sem o pedido) e pedido original no detalhe', async (quem) => {
    const lista = await chamar(tasks, { body: { type: 'list' }, token: token[quem] });
    expect(lista.body.tasks.map((x) => [x.id, x.criadaComIa])).toEqual([
      [3, false],
      [2, true],
      [1, false],
    ]);
    expect(JSON.stringify(lista.body)).not.toMatch(/criada_com_ia|ia_pedido|iaPedido|ERP/);

    const com = await chamadoDe(2, token[quem]);
    expect(com).toMatchObject({ criadaComIa: true, iaPedido: PEDIDO });
    // O chamado antigo nem tem as colunas.
    for (const id of [1, 3]) {
      expect(await chamadoDe(id, token[quem])).toMatchObject({ criadaComIa: false, iaPedido: null });
    }
    expect(com).not.toHaveProperty('ia_pedido');
    expect(com).not.toHaveProperty('criada_com_ia');
  });

  it('a varredura de texto puro alcança as colunas novas', () => {
    db().tabelas.ia_conversas = [{ id: 'c1', conteudo: 'x' }];
    db().tabelas.ia_apelidos = [{ id: 1, termo: 'x', alvo: 'y' }];
    db().linhas('tasks')[0].ia_pedido = 'x';
    const colunas = textoPuroNoBanco(db()).map((a) => `${a.tabela}.${a.coluna}`);
    for (const c of ['tasks.ia_pedido', 'ia_conversas.conteudo', 'ia_apelidos.termo', 'ia_apelidos.alvo']) {
      expect(colunas).toContain(c);
    }
  });
});
