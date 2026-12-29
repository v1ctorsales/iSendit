/*
 * T2, fase 1 (024): importação dos nomes de VPN, túneis e detalhes das WANs; túnel de chamado aberto (pendente, sem
 * renomear nem excluir, mantido na importação); VIP com interface de túnel. Supabase falso em memória. Ainda não há pedido de
 * VPN na API: os chamados são criados direto pela criar_chamado do banco falso.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco } = vi.hoisted(() => ({ banco: { atual: null } }));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmails: vi.fn(async () => ({ ids: [] })),
  enviarEmail: vi.fn(async () => ({ id: 'falso-id' })),
}));

import { cifrarLinha } from '../campos-cifrados.js';
import { ehCifrado, esquecerConferencia } from '../cripto.js';
import { carregarInventario } from '../regra-inventario.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import interfaces from '../../api/interfaces.js';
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
const ler = (nome) => fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', nome), 'utf8');
const CONFIG = ler('config-t2.txt');

beforeEach(() => {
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
});
afterEach(() => vi.restoreAllMocks());

const importar = async (conteudo = CONFIG) => {
  const r = await chamar(localidades, { body: { type: 'import', localidade: 'MATRIZ', conteudo }, token: token.paiA });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
};
const acao = (type, body = {}, extra = {}) =>
  chamar(interfaces, { body: { type, localidade: 'MATRIZ', ...body }, token: token.paiA, ...extra });
const listar = async (tk = token.paiA) => (await acao('list', {}, { token: tk })).body;
const situacao = async () =>
  (await chamar(localidades, { body: { type: 'inventarioStatus', localidade: 'MATRIZ' }, token: token.filhaA })).body;

/** O que a fase seguinte grava ao receber um pedido de VPN. */
const pedirVpn = (nome) =>
  db().rpc('criar_chamado', {
    p_empresa: PAI_A,
    p_tarefa: {
      ...cifrarLinha('tasks', { vpn_info: '{}' }),
      type: 'vpn',
      nome,
      localidade: 'MATRIZ',
      empresa_origem_uuid: FILHA_A,
      empresa_destino_uuid: PAI_A,
    },
    p_depende_de: [],
    p_objeto: null,
  });
const chamadoDe = (nome) =>
  db()
    .linhas('tasks')
    .find((x) => x.nome === nome);
const tunel = (nome) =>
  db()
    .linhas('interfaces')
    .filter((i) => i.nome.toLowerCase().startsWith(nome.toLowerCase()));

describe('importação', () => {
  it('grava túneis, detalhes e nomes cifrados; responde só com números; vpnImportada', async () => {
    expect((await situacao()).vpnImportada).toBe(false);
    const body = await importar();
    expect(body.contagem).toMatchObject({ interfaces: 1, tuneis: 2, sdwan: 2, nomesVpn: 3 });
    expect(JSON.stringify(body)).not.toMatch(/VPN-|LINK_FIBRA|203\.0/);
    expect((await situacao()).vpnImportada).toBe(true);

    const [loc] = db().linhas('localidades');
    expect(ehCifrado(loc.vpn_nomes)).toBe(true);
    expect(JSON.parse(claro('localidades', loc).vpn_nomes)).toEqual([
      'VPN-FILIAL',
      'VPN-SDWAN',
      'VPN-FILIAL_P2 "edit"',
    ]);
    for (const i of db().linhas('interfaces')) {
      expect(i.origem).toBe('import');
      if (i.tipo === 'sdwan') expect(ehCifrado(i.detalhes)).toBe(true);
      else expect(i.detalhes).toBeNull();
    }
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('sem nenhum nome de VPN: grava [] cifrado (importada), nunca null', async () => {
    await importar(ler('config-t0.txt'));
    const [loc] = db().linhas('localidades');
    expect(ehCifrado(loc.vpn_nomes)).toBe(true);
    expect(claro('localidades', loc).vpn_nomes).toBe('[]');
    expect((await situacao()).vpnImportada).toBe(true);
  });

  it.each(['config-t2.txt', 'config-t2-bloco.txt'])('%s: nenhum psksecret no banco, nem decifrando', async (nome) => {
    const texto = ler(nome);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await importar(texto);
    const banco = JSON.stringify(
      ['interfaces', 'objetos', 'localidades'].map((tb) =>
        db()
          .linhas(tb)
          .map((l) => claro(tb, l))
      )
    );
    const valores = [...texto.matchAll(/ENC (\S+)/g)].map((m) => m[1]);
    expect(valores.length).toBeGreaterThan(0);
    for (const s of ['psksecret', ...valores]) expect(banco + JSON.stringify(log.mock.calls)).not.toContain(s);
  });
});

describe('túnel de chamado', () => {
  it('interfaces.list: detalhes só nas zonas SD-WAN; pendente só no túnel de chamado aberto', async () => {
    await importar();
    expect((await pedirVpn('VPN-NOVA')).error).toBeNull();
    const { id, numero } = chamadoDe('VPN-NOVA');
    db().log.length = 0;
    const lista = await listar(token.filhaA);
    const de = (nome) => lista.find((i) => i.nome === nome);
    expect(de('virtual-wan-link')).toEqual({
      nome: 'virtual-wan-link',
      tipo: 'sdwan',
      membros: ['wan1', 'wan2'],
      detalhes: {
        wan1: { alias: 'LINK_FIBRA', ip: '203.0.113.2', tunel: false },
        wan2: { alias: null, ip: null, tunel: false },
      },
    });
    expect(de('VPN-NOVA')).toEqual({
      nome: 'VPN-NOVA',
      tipo: 'vpn',
      membros: [],
      pendente: { tarefaId: id, numero, status: 'aberto' },
    });
    expect(de('ssl.root')).toEqual({ nome: 'ssl.root', tipo: 'vpn', membros: [] });
    expect(db().log.filter((l) => l.tabela === 'tasks')).toHaveLength(1);

    chamadoDe('VPN-NOVA').status = 'concluido';
    expect((await listar()).find((i) => i.nome === 'VPN-NOVA')).not.toHaveProperty('pendente');
  });

  it('renomear e excluir: 409 enquanto aberto; concluído, volta a poder', async () => {
    await pedirVpn('VPN-NOVA');
    const { numero } = chamadoDe('VPN-NOVA');
    for (const [type, body] of [
      ['rename', { oldName: 'VPN-NOVA', newName: 'OUTRA' }],
      ['delete', { nome: 'VPN-NOVA' }],
    ]) {
      const r = await acao(type, body);
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({
        code: 'interface_de_chamado',
        message: `Este túnel é do chamado #${numero}. Conclua ou cancele o chamado.`,
      });
    }
    const en = await acao('delete', { nome: 'VPN-NOVA' }, { headers: { 'x-idioma': 'en' } });
    expect(en.body.message).toContain(`ticket #${numero}`);
    expect(tunel('VPN-NOVA')).toHaveLength(1);

    chamadoDe('VPN-NOVA').status = 'concluido';
    // Só a caixa: não colide com ele mesmo.
    expect((await acao('rename', { oldName: 'VPN-NOVA', newName: 'vpn-nova' })).status).toBe(200);
    expect((await acao('delete', { nome: 'vpn-nova' })).status).toBe(200);
    expect(tunel('VPN-NOVA')).toHaveLength(0);
  });

  it('criar e renomear comparam com o túnel do chamado, sem diferenciar maiúsculas nem o alias', async () => {
    await pedirVpn('VPN-NOVA');
    await acao('create', { nome: 'port9' });
    for (const nome of ['vpn-nova', 'VPN-Nova (alias: X)']) {
      expect((await acao('create', { nome })).body.code).toBe('duplicado');
      expect((await acao('rename', { oldName: 'port9', newName: nome })).body.code).toBe('duplicado');
    }
  });

  it('importação: o túnel de chamado aberto fica; o de concluído sai', async () => {
    await pedirVpn('VPN-NOVA');
    await pedirVpn('VPN-PRONTA');
    chamadoDe('VPN-PRONTA').status = 'concluido';
    await importar();
    expect(tunel('VPN-NOVA')).toMatchObject([{ origem: 'tarefa', tipo: 'vpn' }]);
    expect(tunel('VPN-PRONTA')).toEqual([]);
  });

  it.each(['VPN-FILIAL', 'vpn-filial'])(
    'importação: %s já está no arquivo (com alias): vale o do firewall',
    async (nome) => {
      await pedirVpn(nome);
      await importar();
      expect(tunel(nome)).toMatchObject([{ nome: 'VPN-FILIAL (alias: Filial SP)', origem: 'import', tarefa_id: null }]);
    }
  );

  it('banco (024): túnel repetido = 23505 sem gravar o chamado; cancelar tira o túnel', async () => {
    await pedirVpn('VPN-NOVA');
    expect((await pedirVpn('vpn-nova')).error.code).toBe('23505');
    expect(db().linhas('tasks')).toHaveLength(1);
    const r = await db().rpc('mudar_status_chamado', {
      p_empresa: PAI_A,
      p_papel: 'pai',
      p_tarefa: chamadoDe('VPN-NOVA').id,
      p_status: 'cancelado',
    });
    expect(r.error).toBeNull();
    expect(tunel('VPN-NOVA')).toEqual([]);
  });

  it('carregarInventario: nome sem alias, detalhes decifrados, origem e tarefa_id', async () => {
    await importar();
    await pedirVpn('VPN-NOVA');
    const { interfaces: lista } = await carregarInventario(PAI_A, 'MATRIZ');
    const de = (nome) => lista.find((i) => i.nome === nome);
    expect(de('VPN-FILIAL')).toEqual({
      nome: 'VPN-FILIAL',
      alias: 'Filial SP',
      tipo: 'vpn',
      membros: [],
      detalhes: null,
      origem: 'import',
      tarefa_id: null,
    });
    expect(de('SDWAN-VPN').detalhes).toEqual({ 'VPN-SDWAN': { alias: null, ip: '10.255.0.1', tunel: true } });
    expect(de('VPN-NOVA')).toMatchObject({ origem: 'tarefa', tarefa_id: chamadoDe('VPN-NOVA').id });
  });
});

describe('VIP (023) com interface de túnel', () => {
  it.each(['VPN-FILIAL', 'VPN-FILIAL (alias: Filial SP)', 'ssl.root', 'VPN-SDWAN'])('%s é aceita', async (extintf) => {
    await importar();
    const vip = { extip: '200.1.1.10', mappedip: '10.0.0.50', extintf };
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', formType: 'vip', nomeObj: 'VIP_VPN', localidade: 'MATRIZ', vip },
      token: token.filhaA,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  });
});
