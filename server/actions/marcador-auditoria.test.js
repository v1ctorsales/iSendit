/*
 * Auditoria, fase 1 (020): marcador `ISendIt#<nº>` no comentário de todo script. O número é reservado
 * (reservar_numero_chamado) depois de toda validação e antes do script; o criar_chamado grava esse mesmo número.
 * A localidade MATRIZ é importada do config-t0.txt.
 */
import fs from 'node:fs';
import path from 'node:path';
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
import { claro, linhasCriptoChaves } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import localidades from '../../api/localidades.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;

const PAI_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA_A = 'aaaaaaaa-1111-4000-8000-0000000000a1';

const EMPRESAS = {
  paiA: { id: 1, uuid: PAI_A, nome: 'MSP A', email: 'a@pai', destinataria: true, empresaPai_uuid: null },
  filhaA: { id: 3, uuid: FILHA_A, nome: 'Cliente A', email: 'a@filha', destinataria: false, empresaPai_uuid: PAI_A },
};
const token = Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)]));

const CONFIG_T0 = fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', 'config-t0.txt'), 'utf8');

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [{ id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A }],
    interfaces: [],
    objetos: [],
    tasks: [],
  });
  esquecerConferencia();
  const imp = await chamar(localidades, {
    body: { type: 'import', localidade: 'MATRIZ', conteudo: CONFIG_T0 },
    token: token.paiA,
  });
  expect(imp.status).toBe(200);
  emails.length = 0;
});

afterEach(() => vi.restoreAllMocks());

const REGRA = {
  type: 'createRegra',
  nomeRegra: 'NOVA-REGRA',
  interfaceOrigem: 'ZONA_LAN',
  interfaceDestino: 'SDWAN-INET',
  objetoorigem: 'REDE_LAN',
  objetodestino: 'all',
  porta: 'HTTPS',
  action: 'accept',
  nat: 'enable',
  localidade: 'MATRIZ',
};
const OBJETO = {
  type: 'createObjeto',
  formType: 'fqdn',
  nomeObj: 'SITE_NOVO',
  fqdn: 'novo.exemplo.com',
  localidade: 'MATRIZ',
};

const criarRegra = (extra = {}) => chamar(tasks, { body: { ...REGRA, ...extra }, token: token.filhaA });
const criarObjeto = (extra = {}) => chamar(tasks, { body: { ...OBJETO, ...extra }, token: token.filhaA });
const tarefa = (id) =>
  claro(
    'tasks',
    db()
      .linhas('tasks')
      .find((t) => t.id === id)
  );
const contador = () => db().contadores.get(PAI_A) ?? 0;
const comentario = (script) => script.split('\n').filter((l) => l.startsWith('    set comment '));

describe('createRegra com o marcador', () => {
  it('"Liberar acesso ao ERP" no chamado #123 → set comment "Liberar acesso ao ERP | ISendIt#123"', async () => {
    db().contadores.set(PAI_A, 122);
    const r = await criarRegra({ desc: 'Liberar acesso ao ERP' });
    expect(r.status).toBe(200);
    expect(r.body.numero).toBe(123);
    const t = tarefa(r.body.taskId);
    expect(t.numero).toBe(123);
    expect(comentario(t.script)).toEqual(['    set comment "Liberar acesso ao ERP | ISendIt#123"']);
    // A descrição guarda só o texto do usuário.
    expect(t.descricao).toBe('Liberar acesso ao ERP');
    // O e-mail leva o script com o marcador.
    expect(emails.some((e) => e.html.includes('Liberar acesso ao ERP | ISendIt#123'))).toBe(true);
  });

  it('sem comentário: só o marcador; get devolve o mesmo número e o script', async () => {
    const r = await criarRegra();
    const get = await chamar(tasks, { body: { type: 'get', taskId: r.body.taskId }, token: token.paiA });
    expect(get.body.task.numero).toBe(r.body.numero);
    expect(comentario(get.body.task.script)).toEqual([`    set comment "ISendIt#${r.body.numero}"`]);
    expect(get.body.task.descricao).toBe('');
  });

  it('dois chamados seguidos (regra e objeto) → números seguidos, cada um no próprio marcador', async () => {
    const a = await criarRegra({ nomeRegra: 'R1' });
    const b = await criarObjeto();
    expect(b.body.numero).toBe(a.body.numero + 1);
    expect(comentario(tarefa(a.body.taskId).script)).toEqual([`    set comment "ISendIt#${a.body.numero}"`]);
    expect(comentario(tarefa(b.body.taskId).script)).toEqual([`    set comment "ISendIt#${b.body.numero}"`]);
  });

  it.each(['ISendIt#', 'isendit#', 'ISENDIT#9', 'texto com IsEnDiT#5 no meio'])(
    'recusa %s (400), sem gastar número',
    async (desc) => {
      const antes = contador();
      const r = await criarRegra({ desc });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('validacao');
      expect(r.body.message).toBe('O comentário não pode conter ISendIt#.');
      expect(contador()).toBe(antes);
      expect(db().linhas('tasks')).toHaveLength(0);
    }
  );

  it('mensagem em inglês', async () => {
    const r = await chamar(tasks, {
      body: { ...REGRA, desc: 'isendit#1' },
      token: token.filhaA,
      headers: { 'x-idioma': 'en' },
    });
    expect(r.status).toBe(400);
    expect(r.body.message).toBe('The comment cannot contain ISendIt#.');
  });

  it('1000 caracteres aceito; 1001 recusado', async () => {
    expect((await criarRegra({ desc: 'a'.repeat(1001) })).status).toBe(400);
    expect((await criarRegra({ desc: 'a'.repeat(1000) })).status).toBe(200);
  });

  it('o limite conta o texto escapado: 501 aspas recusadas, 500 aceitas, cabendo em 1023', async () => {
    expect((await criarRegra({ desc: '"'.repeat(501) })).status).toBe(400);
    db().contadores.set(PAI_A, 999_999_998);
    const r = await criarRegra({ desc: '"'.repeat(500) });
    expect(r.status).toBe(200);
    const linha = comentario(tarefa(r.body.taskId).script)[0];
    const valor = linha.slice('    set comment "'.length, -1);
    expect(valor.length).toBeLessThanOrEqual(1023);
    expect(valor.endsWith(' | ISendIt#999999999')).toBe(true);
  });

  it('erro de validação de negócio (409 nome duplicado, 400 inventário) não reserva número', async () => {
    const antes = contador();
    expect((await criarRegra({ objetoorigem: 'NAO_EXISTE' })).status).toBe(400);
    const ok = await criarRegra({ nomeRegra: 'UNICA' });
    expect(ok.body.numero).toBe(antes + 1);
    expect((await criarRegra({ nomeRegra: 'UNICA' })).status).toBe(409);
    expect(contador()).toBe(antes + 1);
  });
});

describe('createObjeto com o marcador', () => {
  it('sem comentário: set comment "ISendIt#<nº>" igual ao número gravado e devolvido', async () => {
    db().contadores.set(PAI_A, 123);
    const r = await criarObjeto();
    expect(r.status).toBe(200);
    expect(r.body.numero).toBe(124);
    const t = tarefa(r.body.taskId);
    expect(t.numero).toBe(124);
    expect(comentario(t.script)).toEqual(['    set comment "ISendIt#124"']);
  });

  it('com comentário (aspas e barra): escape uma vez, marcador intacto no fim', async () => {
    db().contadores.set(PAI_A, 6);
    const r = await criarObjeto({ desc: 'a "b" \\c' });
    expect(r.status).toBe(200);
    const t = tarefa(r.body.taskId);
    expect(comentario(t.script)).toEqual(['    set comment "a \\"b\\" \\\\c | ISendIt#7"']);
    expect(t.descricao).toBe('a "b" \\c');
  });

  it.each([
    ['mac', { formType: 'mac', nomeObj: 'CAMS', macs: 'aa:bb:cc:dd:ee:ff' }],
    ['servico', { formType: 'servico', nomeObj: 'APP', protocolo: 'TCP', portas: '8443' }],
    ['grupoServico', { formType: 'grupoServico', nomeObj: 'GS', membros: 'HTTPS' }],
    ['addressGroup', { formType: 'addressGroup', nomeObj: 'GA', membros: 'REDE_LAN' }],
    ['ip', { formType: 'ip', nomeObj: 'H1', ip: '10.9.9.9', masc: '/32' }],
  ])('%s: marcador com o número do chamado', async (_tipo, dto) => {
    const r = await criarObjeto({ ...dto, fqdn: undefined, desc: 'x' });
    expect(r.status).toBe(200);
    expect(comentario(tarefa(r.body.taskId).script)).toEqual([`    set comment "x | ISendIt#${r.body.numero}"`]);
  });

  it.each(['ISendIt#', 'isendit#', 'ISENDIT#9'])('recusa %s (400), sem gastar número', async (desc) => {
    const antes = contador();
    const r = await criarObjeto({ desc });
    expect(r.status).toBe(400);
    expect(r.body.message).toBe('O comentário não pode conter ISendIt#.');
    expect(contador()).toBe(antes);
  });

  it('235 caracteres aceito; 236 recusado (sem gastar número)', async () => {
    const antes = contador();
    expect((await criarObjeto({ desc: 'a'.repeat(236) })).status).toBe(400);
    expect(contador()).toBe(antes);
    expect((await criarObjeto({ desc: 'a'.repeat(235) })).status).toBe(200);
  });

  it('nome duplicado (409) não reserva número', async () => {
    expect((await criarObjeto()).status).toBe(200);
    const antes = contador();
    expect((await criarObjeto()).status).toBe(409);
    expect(contador()).toBe(antes);
  });
});

describe('criar_chamado com número reservado (fake da 020)', () => {
  it('número não reservado pela empresa = IS422; repetido = erro do índice único', async () => {
    const { data: n } = await db().rpc('reservar_numero_chamado', { p_empresa: PAI_A });
    const linha = {
      empresa_destino_uuid: PAI_A,
      empresa_origem_uuid: FILHA_A,
      localidade: 'MATRIZ',
      type: 'fqdn',
      nome: 'X',
    };
    const acima = await db().rpc('criar_chamado', {
      p_empresa: PAI_A,
      p_tarefa: { ...linha, numero: n + 1 },
      p_depende_de: [],
      p_objeto: null,
    });
    expect(acima.error?.code).toBe('IS422');
    const ok = await db().rpc('criar_chamado', {
      p_empresa: PAI_A,
      p_tarefa: { ...linha, numero: n },
      p_depende_de: [],
      p_objeto: null,
    });
    expect(ok.data.numero).toBe(n);
    const repetido = await db().rpc('criar_chamado', {
      p_empresa: PAI_A,
      p_tarefa: { ...linha, nome: 'Y', numero: n },
      p_depende_de: [],
      p_objeto: null,
    });
    expect(repetido.error?.code).toBe('23505');
    // Sem número (código no ar antes do deploy): o trigger numera.
    const semNumero = await db().rpc('criar_chamado', {
      p_empresa: PAI_A,
      p_tarefa: { ...linha, nome: 'Z' },
      p_depende_de: [],
      p_objeto: null,
    });
    expect(semNumero.data.numero).toBe(n + 1);
  });
});
