/*
 * Pedir com IA (025): conversarIa, tipos de pedido, limites, apelidos e o selo do chamado. Supabase e provedor falsos (nenhuma
 * chamada externa).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, ia } = vi.hoisted(() => ({
  banco: { atual: null },
  ia: { provedor: null, recebidos: [], responder: null },
}));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmails: vi.fn(async () => ({ ids: [] })),
}));
vi.mock('../ia/provedor.js', () => ({
  provedorAtivo: () => ia.provedor,
  interpretar: async (pedido) => {
    ia.recebidos.push(pedido);
    return { dados: await ia.responder(pedido), tokensEntrada: 1000, tokensSaida: 200 };
  },
}));

import { cifrarLinha, decifrarLinha } from '../campos-cifrados.js';
import { ErroDeIa } from '../ia/comum.js';
import { ESQUEMAS } from '../ia/interpretar.js';
import { enviarEmails } from '../mailer.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';
import tasks from '../../api/tasks.js';

const db = () => banco.atual;
const PAI = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const OUTRA = 'aaaaaaaa-1111-4000-8000-0000000000a2';
const EMPRESAS = {
  pai: { id: 1, uuid: PAI, nome: 'MSP Alfa', email: 'a@pai.example', destinataria: true, empresaPai_uuid: null },
  filha: { id: 2, uuid: FILHA, nome: 'Padaria Sol', email: 'a@sol.example', destinataria: false, empresaPai_uuid: PAI },
  outra: { id: 3, uuid: OUTRA, nome: 'Outra', email: 'a@outra.example', destinataria: false, empresaPai_uuid: PAI },
};
const ana = usuario({
  id: 'aaaaaaaa-9999-4000-8000-0000000000a9',
  empresa: FILHA,
  nome: 'Ana',
  email: 'ana@sol.example',
});
const token = {
  ...Object.fromEntries(Object.entries(EMPRESAS).map(([k, e]) => [k, tokenDe(e)])),
  ana: tokenDe(EMPRESAS.filha, ana),
};

const objeto = (id, nome, info, categoria = 'endereco', extra = {}) =>
  cifrarLinha('objetos', { id, nome, info, categoria, localidade: 'MATRIZ', empresa: PAI, origem: 'import', ...extra });
const INVENTARIO = () => [
  objeto(1, 'all', null),
  objeto(2, 'SRV-TOTVS-01', 'set subnet 10.0.0.5 255.255.255.255'),
  objeto(3, 'REDE-LOJA', 'set subnet 10.1.0.0 255.255.255.0'),
  objeto(4, 'SITE-LOJA', 'set fqdn "loja.exemplo.com"'),
  objeto(5, 'HTTPS', 'TCP 443', 'servico'),
  objeto(6, 'APP-8443', 'TCP 8443', 'servico'),
  objeto(7, 'carlos.lima', 'password', 'usuario'),
  objeto(8, 'DIRETORIA', null, 'grupo_usuario'),
];

const VAZIA = {
  tipo: 'regra',
  assunto_fora: 'nenhum',
  origem: [],
  destino: [],
  servicos: [],
  interface_origem: '',
  interface_destino: '',
  usuarios: [],
  grupos_usuarios: [],
  acao: '',
  log_tudo: '',
  finalidade: '',
  varios_pedidos: false,
  pergunta: '',
};
/** O que o provedor falso responde: campos fixos, ou uma função do que ele recebeu. */
const responder = (campos) => {
  ia.responder = async (pedido) => ({
    ...VAZIA,
    ...(typeof campos === 'function' ? campos(JSON.parse(pedido.mensagem)) : campos),
  });
};
const falhar = (motivo) => {
  ia.responder = async () => {
    throw new ErroDeIa(motivo);
  };
};

let logs;
beforeEach(() => {
  ia.provedor = { id: 'groq', nome: 'Groq', modelo: 'modelo-x', limiteDia: 60 };
  ia.recebidos = [];
  responder({ destino: ['NOME_1'] });
  vi.mocked(enviarEmails).mockClear();
  logs = [];
  for (const nivel of ['log', 'warn', 'error'])
    vi.spyOn(console, nivel).mockImplementation((...a) => logs.push(a.join(' ')));
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', ia_ativa: true }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [...proprietariosDe(empresas), ana],
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI, filha_uuid: FILHA, central_nat: false },
      { id: 11, nome: 'LOJA', empresa: PAI, filha_uuid: FILHA, central_nat: false },
      { id: 12, nome: 'ALHEIA', empresa: PAI, filha_uuid: OUTRA, central_nat: false },
    ],
    interfaces: [
      { id: 1, nome: 'port1 (alias: Link Vivo)', localidade: 'MATRIZ', empresa: PAI, tipo: 'interface' },
      { id: 2, nome: 'port2', localidade: 'MATRIZ', empresa: PAI, tipo: 'interface' },
    ],
    objetos: [
      ...INVENTARIO(),
      objeto(9, 'HTTPS', 'TCP 443', 'servico', { localidade: 'LOJA' }),
      objeto(10, 'HTTPS', 'TCP 443', 'servico', { localidade: 'ALHEIA' }),
    ],
    tasks: [],
    tentativas_acesso: [],
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const acao = (type, body, tk = token.filha, headers) => chamar(tasks, { body: { type, ...body }, token: tk, headers });
const falar = (mensagem, extra = {}, tk) => acao('conversarIa', { localidade: 'MATRIZ', mensagem, ...extra }, tk);
const conversas = () => db().linhas('ia_conversas');
const conteudoDe = (id) =>
  JSON.parse(
    decifrarLinha(
      'ia_conversas',
      conversas().find((c) => c.id === id)
    ).conteudo
  );
const tentativas = (chave) =>
  db()
    .linhas('tentativas_acesso')
    .find((t) => t.chave === chave)?.total ?? 0;

describe('conversarIa', () => {
  it('da frase aos campos, com o nome do inventário', async () => {
    responder({
      origem: ['IP_1'],
      destino: ['NOME_1'],
      servicos: [{ nome: 'HTTPS', protocolo: '', porta: '' }],
      acao: 'permitir',
      finalidade: 'acesso ao NOME_1',
    });
    const r = await falar('libera do 10.1.0.0/24 pro srv totvs 01 em HTTPS');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      conversaId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      restantes: 11,
      tipo: 'regra',
      assuntoFora: 'nenhum',
      pergunta: '',
      variasRegras: false,
      removidos: [],
    });
    expect(r.body.mudancas.filter((m) => m.termo)).toEqual([
      { campo: 'origem', termo: '10.1.0.0/24', situacao: 'preenchido', via: 'ip', nomes: ['REDE-LOJA'] },
      { campo: 'destino', termo: 'srv totvs 01', situacao: 'preenchido', via: 'nome', nomes: ['SRV-TOTVS-01'] },
      { campo: 'portas', termo: 'HTTPS', situacao: 'preenchido', via: 'nome', nomes: ['HTTPS'] },
      { campo: 'action', termo: 'permitir', situacao: 'preenchido', valor: 'accept' },
      { campo: 'desc', termo: 'acesso ao srv totvs 01', situacao: 'preenchido', valor: 'acesso ao srv totvs 01' },
    ]);
    expect(conversas()[0]).toMatchObject({
      empresa_uuid: FILHA,
      usuario_id: FILHA,
      localidade_id: 10,
      mensagens: 1,
      tokens_entrada: 1000,
      tokens_saida: 200,
      provedor: 'groq',
      modelo: 'modelo-x',
    });
  });

  it('⚠ nada identificável sai para a IA, nem na segunda mensagem; nada vai para o log', async () => {
    responder((p) => ({
      origem: ['NOME_1', 'IP_1', p.mensagem_nova.slice(0, 150)],
      interface_origem: 'NOME_2',
      finalidade: 'pedido da EMPRESA_1',
    }));
    const frases = [
      'Aqui na Padaria Sol o carlos.lima (carlos@sol.example, 10.0.0.5, 00:11:22:33:44:55) da DIRETORIA usa o SRV-TOTVS-01',
      'pelo link vivo / port2 até loja.exemplo.com e app-8443, na rede loja, 2001:db8::7, senha: Trovao#77 e psk Xy12zz',
    ];
    const um = await falar(frases[0]);
    // O inventário mudou entre as mensagens: o que era texto agora é nome de objeto, e a interpretação anterior o esconde.
    db().tabelas.objetos.push(objeto(20, 'usa o', null));
    const dois = await falar(frases[1], { conversaId: um.body.conversaId });
    const tres = await falar('e avisa a MSP Alfa', { conversaId: um.body.conversaId });
    expect([um.status, dois.status, tres.status]).toEqual([200, 200, 200]);

    const enviado = ia.recebidos.map((p) => p.mensagem).join('\n');
    expect(ia.recebidos).toHaveLength(3);
    const proibidos = [
      ...INVENTARIO()
        .map((o) => decifrarLinha('objetos', o).nome)
        .filter((n) => !['all', 'HTTPS'].includes(n)),
      ...['port1', 'port2', 'link vivo', 'Padaria', 'MSP'],
      ...['10.0.0.5', '10.1.0.0', '2001:db8', '00:11:22', '@', 'sol.example', 'exemplo.com', 'Trovao', 'Xy12zz'],
      ...['config firewall', 'set subnet', 'set '],
    ];
    for (const p of proibidos) expect(enviado.toLowerCase()).not.toContain(p.toLowerCase());
    for (const p of ia.recebidos.slice(1)) expect(p.mensagem).not.toContain('usa o');
    expect(Object.keys(JSON.parse(ia.recebidos[1].mensagem))).toEqual([
      'idioma_da_pergunta',
      'interpretacao_anterior',
      'mensagens_anteriores',
      'marcadores',
      'mensagem_nova',
    ]);
    expect(JSON.parse(ia.recebidos[0].mensagem).marcadores).toMatchObject({ EMAIL_1: 'e-mail', EMPRESA_1: 'empresa' });

    // A resposta volta com os valores; o banco fica cifrado, e o segredo nem cifrado.
    expect(um.body.mudancas.find((m) => m.campo === 'desc').valor).toBe('pedido da Padaria Sol');
    expect(textoPuroNoBanco(db())).toEqual([]);
    expect(JSON.stringify(conteudoDe(um.body.conversaId))).not.toMatch(/Trovao|Xy12zz/);
    expect(logs).toEqual([]);
  });

  it('segunda mensagem: só o que mudou; manda a interpretação anterior e soma os tokens', async () => {
    const { body } = await falar('para o SRV-TOTVS-01');
    responder((p) => {
      expect(p.interpretacao_anterior.destino).toEqual(['NOME_1']);
      expect(p.mensagens_anteriores).toEqual(['para o NOME_1']);
      return { destino: ['IP_1'], pergunta: 'É o NOME_1?' };
    });
    const r = await falar('não, é o 10.0.0.9', { conversaId: body.conversaId });
    expect(r.body.removidos).toEqual([{ campo: 'destino', termo: 'SRV-TOTVS-01' }]);
    expect(r.body.mudancas.find((m) => m.campo === 'destino')).toMatchObject({
      situacao: 'nao_encontrado',
      novoObjeto: { tipo: 'ip', ip: '10.0.0.9', masc: '/32' },
    });
    expect(r.body).toMatchObject({ conversaId: body.conversaId, restantes: 10, pergunta: 'É o SRV-TOTVS-01?' });
    expect(conversas()).toHaveLength(1);
    expect(conversas()[0]).toMatchObject({ mensagens: 2, tokens_entrada: 2000, tokens_saida: 400 });
  });

  it('palavra junto do IP não atrapalha a busca; nos outros campos o texto fica', async () => {
    responder({ origem: ['notebook IP_1'], destino: ['internet'], finalidade: 'notebook IP_1' });
    const { body } = await falar('do notebook 10.0.0.5 pra internet');
    expect(body.mudancas[0]).toMatchObject({ termo: '10.0.0.5', situacao: 'preenchido', nomes: ['SRV-TOTVS-01'] });
    expect(body.mudancas[1]).toMatchObject({
      situacao: 'escolher',
      opcoes: [{ nome: 'all' }],
      conferirInterface: 'interfaceDestino',
    });
    expect(body.mudancas.find((m) => m.campo === 'desc').valor).toBe('notebook 10.0.0.5');
    expect(JSON.parse(ia.recebidos[0].mensagem).mensagem_nova).toBe('do notebook IP_1 pra internet');
  });

  it('conversa fiada no meio não desfaz o pedido', async () => {
    const { body } = await falar('para o SRV-TOTVS-01');
    responder({ tipo: 'fora', assunto_fora: 'nat' });
    const r = await falar('e o nat?', { conversaId: body.conversaId });
    expect(r.body).toMatchObject({
      tipo: 'regra',
      tipoDetectado: 'fora',
      assuntoFora: 'nat',
      mudancas: [],
      removidos: [],
    });
    expect(conteudoDe(body.conversaId).interpretacao.destino).toEqual(['SRV-TOTVS-01']);
  });

  it('a pergunta é pedida no idioma da requisição', async () => {
    await acao('conversarIa', { localidade: 'MATRIZ', mensagem: 'allow it' }, token.filha, { 'x-idioma': 'en' });
    expect(JSON.parse(ia.recebidos[0].mensagem).idioma_da_pergunta).toBe('inglês');
  });

  it('VIP não preenche com o Central NAT ligado', async () => {
    db()
      .linhas('objetos')
      .push(objeto(30, 'VIP-LOJA', JSON.stringify({ extip: '203.0.113.9' }), 'vip'));
    expect((await falar('VIP-LOJA')).body.mudancas[0]).toMatchObject({ situacao: 'preenchido', nomes: ['VIP-LOJA'] });
    db().linhas('localidades')[0].central_nat = true;
    expect((await falar('VIP-LOJA')).body.mudancas[0].situacao).toBe('nao_encontrado');
  });
});

describe('IA mal comportada', () => {
  const preenchidos = (r) => r.body.mudancas.filter((m) => m.situacao === 'preenchido');

  it('nome que não existe, HTML e marcador inventado nunca chegam preenchidos', async () => {
    responder({
      origem: ['SERVIDOR-INVENTADO', '<img src=x onerror=alert(1)>'],
      destino: ['NOME_9', '[SEGREDO]'],
      interface_origem: 'port99',
      interface_destino: 'NOME_8',
      servicos: [{ nome: 'NOME_7', protocolo: '', porta: 'end\nnext' }],
      finalidade: '<b>x</b> ISendItISendIt##12\nNOME_9',
    });
    const r = await falar('oi');
    expect(preenchidos(r)).toEqual([{ campo: 'desc', termo: 'bx/b 12', situacao: 'preenchido', valor: 'bx/b 12' }]);
    expect(r.body.mudancas.filter((m) => m.situacao === 'nao_encontrado').map((m) => m.termo)).toEqual([
      'SERVIDOR-INVENTADO',
      '<img src=x onerror=alert(1)>',
      'port99',
    ]);
  });

  it('texto livre enorme é cortado; termo ou lista enorme = 422, sem gravar', async () => {
    responder({ pergunta: 'x'.repeat(5000), finalidade: 'y'.repeat(5000) });
    const r = await falar('oi');
    expect(r.body.pergunta).toHaveLength(300);
    expect(r.body.mudancas.find((m) => m.campo === 'desc').valor).toHaveLength(200);
    for (const dados of [{ origem: ['x'.repeat(5000)] }, { origem: Array(500).fill('a') }]) {
      responder(dados);
      expect(await falar('oi')).toMatchObject({ status: 422, body: { code: 'ia_nao_entendeu' } });
    }
    expect(conversas()).toHaveLength(1);
  });
});

describe('acesso e conversa', () => {
  const NADA = '00000000-0000-4000-8000-000000000000';

  it('localidade de outro cliente = 404; Administradora = 403; sem chamar a IA', async () => {
    expect((await falar('oi', { localidade: 'ALHEIA' })).status).toBe(404);
    expect(await falar('oi', {}, token.pai)).toMatchObject({ status: 403, body: { code: 'papel' } });
    expect((await falar('')).status).toBe(400);
    expect((await falar('x'.repeat(1001))).status).toBe(400);
    expect((await falar('oi', { conversaId: 'x' })).status).toBe(400);
    expect(ia.recebidos).toEqual([]);
  });

  it('desligado no meio da conversa = 403; sem provedor = 503; inventário antigo = 409', async () => {
    const { body } = await falar('oi');
    const empresa = db()
      .linhas('empresas')
      .find((e) => e.uuid === FILHA);
    empresa.ia_ativa = false;
    expect(await falar('oi', { conversaId: body.conversaId })).toMatchObject({
      status: 403,
      body: { code: 'ia_desativada' },
    });
    empresa.ia_ativa = true;
    ia.provedor = null;
    expect(await falar('oi')).toMatchObject({ status: 503, body: { code: 'ia_indisponivel' } });
    ia.provedor = { id: 'groq', nome: 'Groq', modelo: 'm', limiteDia: 60 };
    db().tabelas.objetos = [];
    expect(await falar('oi')).toMatchObject({ status: 409, body: { code: 'inventario_desatualizado' } });
    expect(ia.recebidos).toHaveLength(1);
  });

  it('conversa de outro usuário, cliente ou localidade, encerrada, sem texto ou inexistente = 404', async () => {
    const { conversaId } = (await falar('oi')).body;
    const linha = conversas()[0];
    const quatro04 = async (extra, tk) =>
      expect(await falar('oi', { conversaId, ...extra }, tk)).toMatchObject({
        status: 404,
        body: { code: 'nao_encontrada' },
      });
    await quatro04({}, token.ana);
    await quatro04({ localidade: 'LOJA' });
    await quatro04({ conversaId: NADA });
    await quatro04({ localidade: 'ALHEIA' }, token.outra);
    linha.encerrada_em = '2026-12-01';
    await quatro04({});
    Object.assign(linha, { encerrada_em: null, conteudo: null });
    await quatro04({});
    expect(ia.recebidos).toHaveLength(1);
  });

  it('a 13ª mensagem = 409, sem gastar a cota', async () => {
    const { conversaId } = (await falar('oi')).body;
    conversas()[0].mensagens = 11;
    expect((await falar('oi', { conversaId })).body.restantes).toBe(0);
    expect(await falar('oi', { conversaId })).toMatchObject({ status: 409, body: { code: 'conversa_longa' } });
    expect(tentativas('ia-dia:geral')).toBe(2);
  });

  it('duas mensagens ao mesmo tempo: uma entra, a outra = 409', async () => {
    const { conversaId } = (await falar('oi')).body;
    const rs = await Promise.all([falar('um', { conversaId }), falar('dois', { conversaId })]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(rs.find((r) => r.status === 409).body.code).toBe('conversa_conflito');
    expect(conversas()[0].mensagens).toBe(2);
    expect(conteudoDe(conversaId).mensagens).toHaveLength(2);
  });

  it('conversa nova limpa o texto das paradas há mais de 7 dias', async () => {
    const { conversaId } = (await falar('oi')).body;
    conversas()[0].atualizada_em = new Date(Date.now() - 8 * 86400000).toISOString();
    await falar('outra');
    expect(conversas().find((c) => c.id === conversaId).conteudo).toBeNull();
  });
});

describe('limites e erros do provedor', () => {
  it('5 por minuto por usuário', async () => {
    for (let n = 0; n < 5; n++) expect((await falar('oi')).status).toBe(200);
    const r = await falar('oi');
    expect(r).toMatchObject({ status: 429, body: { code: 'ia_limite' } });
    expect(r.body.segundos).toBeGreaterThan(0);
    // Quem está bloqueado não gasta a cota de todos, e o colega continua.
    expect(tentativas('ia-dia:geral')).toBe(5);
    expect((await falar('oi', {}, token.ana)).status).toBe(200);
  });

  it('por dia: do cliente (20) = ia_limite; do iSendIt inteiro (60 no Groq, 1000 nos outros) = ia_cota', async () => {
    const encher = (chave, total) => {
      const expira_em = new Date(Date.now() + 3600000).toISOString();
      db().tabelas.tentativas_acesso = [{ chave, total, expira_em }];
    };
    encher(`ia-dia:${FILHA}`, 20);
    expect(await falar('oi')).toMatchObject({ status: 429, body: { code: 'ia_limite', segundos: 3600 } });
    encher('ia-dia:geral', 60);
    expect(await falar('oi')).toMatchObject({ status: 429, body: { code: 'ia_cota' } });
    expect(ia.recebidos).toEqual([]);
    ia.provedor = { id: 'gemini', nome: 'Google', modelo: 'g', limiteDia: 1000 };
    encher('ia-dia:geral', 60);
    expect((await falar('oi')).status).toBe(200);
    encher('ia-dia:geral', 1000);
    expect((await falar('oi')).body.code).toBe('ia_cota');
  });

  it.each([
    ['cota', 429, 'ia_cota'],
    ['indisponivel', 503, 'ia_indisponivel'],
    ['configuracao', 503, 'ia_indisponivel'],
    ['recusada', 422, 'ia_nao_entendeu'],
    ['invalida', 422, 'ia_nao_entendeu'],
  ])('%s = %i %s: não conta como mensagem e não apaga nada', async (motivo, status, code) => {
    const { conversaId } = (await falar('oi')).body;
    const antes = JSON.stringify(conversas());
    falhar(motivo);
    const r = await falar('oi', { conversaId });
    expect(r).toMatchObject({ status, body: { code } });
    expect(r.body.message).toMatch(/formulário/);
    expect((await falar('oi')).status).toBe(status);
    expect(JSON.stringify(conversas())).toBe(antes);
  });
});

describe('apelidos', () => {
  const salvar = (termo, alvo = 'SRV-TOTVS-01', extra = {}, tk) =>
    acao('salvarApelidoIa', { localidade: 'MATRIZ', tipo: 'endereco', termo, alvo, ...extra }, tk);
  const listar = async (localidade = 'MATRIZ', tk) => (await acao('listarApelidosIa', { localidade }, tk)).body;

  it('salva cifrado, usa na conversa sem mandar para a IA, troca o alvo e exclui', async () => {
    expect(await salvar('Sistema Fiscal', undefined, {}, token.ana)).toMatchObject({ status: 200 });
    expect(textoPuroNoBanco(db())).toEqual([]);
    expect(db().linhas('ia_apelidos')[0]).toMatchObject({ localidade_id: 10, tipo: 'endereco', criado_por: ana.id });

    responder({ destino: ['sistema fiscal'] });
    const r = await falar('pro sistema fiscal');
    expect(r.body.mudancas[0]).toMatchObject({ via: 'apelido', nomes: ['SRV-TOTVS-01'] });
    expect(JSON.stringify(ia.recebidos)).not.toContain('TOTVS');

    await salvar('SISTEMA-fiscal', 'REDE-LOJA');
    const lista = await listar();
    expect(lista).toEqual([
      { id: expect.any(Number), tipo: 'endereco', termo: 'SISTEMA-fiscal', alvo: 'REDE-LOJA', existe: true },
    ]);
    expect(await listar('LOJA')).toEqual([]);
    expect((await acao('excluirApelidoIa', { localidade: 'LOJA', id: lista[0].id })).status).toBe(404);
    expect((await acao('excluirApelidoIa', { localidade: 'MATRIZ', id: lista[0].id })).status).toBe(200);
    expect(await listar()).toEqual([]);
  });

  it('alvo que sumiu: ignorado na conversa e marcado na lista', async () => {
    await salvar('fiscal');
    db().tabelas.objetos = db()
      .linhas('objetos')
      .filter((o) => o.id !== 2);
    expect((await listar())[0].existe).toBe(false);
    responder({ destino: ['fiscal'] });
    expect((await falar('fiscal')).body.mudancas[0].situacao).toBe('nao_encontrado');
  });

  it.each(['x', '*', ' - ', '10.0.0.1', '10.0.0.0/8', 'a@b.com', 'www.x.com', 'any', 'a\nb'])(
    'recusa o termo %j',
    async (termo) => {
      expect(await salvar(termo)).toMatchObject({ status: 400, body: { code: 'validacao' } });
    }
  );

  it('alvo inexistente ou de outro tipo = 400; localidade alheia = 404; Administradora = 403', async () => {
    for (const [alvo, extra] of [['NAO-EXISTE'], ['HTTPS'], ['SRV-TOTVS-01', { tipo: 'interface' }]]) {
      expect(await salvar('fiscal', alvo, extra)).toMatchObject({ status: 400, body: { code: 'objeto_inexistente' } });
    }
    expect((await salvar('saida', 'port1', { tipo: 'interface' })).status).toBe(200);
    expect((await salvar('fiscal', undefined, { localidade: 'ALHEIA' })).status).toBe(404);
    expect((await salvar('fiscal', undefined, {}, token.pai)).status).toBe(403);
    expect((await acao('listarApelidosIa', { localidade: 'ALHEIA' })).status).toBe(404);
  });

  it('no máximo 200 por localidade; trocar um que existe continua valendo', async () => {
    await salvar('fiscal');
    for (let n = 0; n < 199; n++)
      db()
        .linhas('ia_apelidos')
        .push({ id: 1000 + n, localidade_id: 10, tipo: 'servico', termo_hash: `h${n}` });
    expect(await salvar('outro')).toMatchObject({ status: 422, body: { code: 'limite_apelidos' } });
    expect((await salvar('fiscal', 'REDE-LOJA')).status).toBe(200);
  });
});

describe('selo do chamado', () => {
  const REGRA = {
    localidade: 'MATRIZ',
    nomeRegra: 'LIBERA-ERP',
    porta: 'HTTPS',
    interfaceOrigem: 'port1',
    interfaceDestino: 'port2',
    objetoorigem: 'REDE-LOJA',
    objetodestino: 'SRV-TOTVS-01',
    action: 'accept',
  };
  const criar = (conversaIa, extra = {}, tk) => acao('createRegra', { ...REGRA, conversaIa, ...extra }, tk);
  const chamado = () => decifrarLinha('tasks', db().linhas('tasks').at(-1));
  const conversar = async () => {
    const { conversaId } = (await falar('libera o SRV-TOTVS-01, senha: Trovao#77')).body;
    await falar('da REDE-LOJA', { conversaId });
    return conversaId;
  };

  it('regra: selo, pedido como a pessoa escreveu, e a conversa termina sem texto', async () => {
    const id = await conversar();
    const r = await criar(id);
    expect(r.status).toBe(200);
    expect(chamado()).toMatchObject({
      criada_com_ia: true,
      ia_pedido: 'libera o SRV-TOTVS-01, senha: [SEGREDO]\nda REDE-LOJA',
    });
    expect(conversas()[0]).toMatchObject({
      tarefa_id: r.body.taskId,
      conteudo: null,
      encerrada_em: expect.any(String),
    });
    expect(conversas()[0].tokens_entrada).toBe(2000);
    expect(textoPuroNoBanco(db())).toEqual([]);
    const [{ html }] = vi.mocked(enviarEmails).mock.calls[0][0];
    expect(html).toContain('Criada com IA');
    expect(html).not.toMatch(/SEGREDO|libera o/);

    // Encerrada: não dá selo a outro chamado.
    expect((await criar(id, { nomeRegra: 'OUTRA' })).status).toBe(200);
    expect(chamado().criada_com_ia).toBe(false);
  });

  it('objeto do painel (conversaContinua): selo sem encerrar; a regra ainda usa a mesma conversa', async () => {
    const id = await conversar();
    const objetoNovo = { localidade: 'MATRIZ', formType: 'ip', nomeObj: 'SRV-NOVO', ip: '10.0.0.9', masc: '/32' };
    expect((await acao('createObjeto', { ...objetoNovo, conversaIa: id, conversaContinua: true })).status).toBe(200);
    expect(chamado().criada_com_ia).toBe(true);
    expect(conversas()[0]).toMatchObject({ encerrada_em: null, tarefa_id: null });
    await criar(id);
    expect(chamado()).toMatchObject({ type: 'regrafw', criada_com_ia: true });
  });

  it('conversa de outro usuário, de outra localidade, inexistente ou valor estranho: chamado normal, sem selo', async () => {
    const id = await conversar();
    const casos = [
      [id, {}, token.ana],
      ['00000000-0000-4000-8000-000000000000'],
      ['nada'],
      [{ a: 1 }],
      [null],
      [undefined],
    ];
    for (const [n, [conversaIa, extra, tk]] of casos.entries()) {
      expect((await criar(conversaIa, { ...extra, nomeRegra: `R${n}` }, tk)).status).toBe(200);
      expect(chamado().criada_com_ia).toBe(false);
      expect(chamado().ia_pedido ?? null).toBeNull();
    }
    conversas()[0].localidade_id = 11;
    await criar(id, { nomeRegra: 'R99' });
    expect(chamado().criada_com_ia).toBe(false);
    expect(conversas()[0].conteudo).not.toBeNull();
    expect(vi.mocked(enviarEmails).mock.calls.at(-1)[0][0].html).not.toContain('Criada com IA');
  });

  it('não afrouxa nenhuma conferência, e um erro não encerra a conversa', async () => {
    const id = await conversar();
    expect(await criar(id, { objetodestino: 'INVENTADO' })).toMatchObject({
      status: 400,
      body: { code: 'objeto_inexistente' },
    });
    expect(conversas()[0].encerrada_em).toBeNull();
  });

  it('pedido de até 4000 caracteres', async () => {
    const id = await conversar();
    const linha = conversas()[0];
    const conteudo = { ...conteudoDe(id), mensagens: Array(12).fill('x'.repeat(1000)) };
    Object.assign(linha, cifrarLinha('ia_conversas', { conteudo: JSON.stringify(conteudo) }));
    await criar(id);
    expect(chamado().ia_pedido).toHaveLength(4000);
  });
});

/* ------------------------------------------------------------------ */
/* Fase 4: tipos de pedido                                             */
/* ------------------------------------------------------------------ */

const VAZIOS = { string: '', array: [], boolean: false, enum: '' };
const vaziaDe = (bloco) => ({
  ...Object.fromEntries(Object.entries(ESQUEMAS[bloco].shape).map(([campo, z]) => [campo, VAZIOS[z.def.type]])),
  tipo: bloco,
  assunto_fora: 'nenhum',
});
const blocoDe = (pedido) => pedido.nomeEsquema.replace('pedido_de_', '');
/** O provedor falso responde conforme o bloco do prompt que recebeu. */
const porBloco = (respostas) => {
  ia.responder = async (pedido) => ({ ...vaziaDe(blocoDe(pedido)), ...respostas[blocoDe(pedido)] });
};
const blocos = () => ia.recebidos.map(blocoDe);
const de = (r, campo) => r.body.mudancas.find((x) => x.campo === campo);

describe('descobrir o tipo', () => {
  const VPN = { vpn: { peer: 'IP_1' } };

  it('palpite certo: uma chamada', async () => {
    porBloco(VPN);
    const r = await falar('fecha uma vpn ipsec com 198.51.100.7');
    expect(r.body).toMatchObject({ tipo: 'vpn', tipoDetectado: 'vpn', tipoSugerido: null });
    expect(de(r, 'peer')).toMatchObject({ situacao: 'valor', valor: '198.51.100.7' });
    expect(blocos()).toEqual(['vpn']);
  });

  it('palpite errado: duas, com o bloco certo; soma os tokens e conta só no limite geral', async () => {
    porBloco({ regra: { tipo: 'vpn' }, ...VPN });
    const r = await falar('quero falar com a 198.51.100.7');
    expect(r.body).toMatchObject({ tipo: 'vpn', restantes: 11 });
    expect(de(r, 'peer').valor).toBe('198.51.100.7');
    expect(blocos()).toEqual(['regra', 'vpn']);
    expect(conversas()[0]).toMatchObject({ mensagens: 1, tokens_entrada: 2000 });
    expect([tentativas('ia-dia:geral'), tentativas(`ia-dia:${FILHA}`)]).toEqual([2, 1]);
  });

  it('a segunda discorda: indefinido, nunca uma terceira', async () => {
    porBloco({ regra: { tipo: 'vpn' }, vpn: { tipo: 'objeto', pergunta: 'O que você quer?' } });
    const r = await falar('oi');
    expect(r.body).toMatchObject({
      tipo: null,
      tipoDetectado: 'indefinido',
      mudancas: [],
      pergunta: 'O que você quer?',
    });
    expect(ia.recebidos).toHaveLength(2);
  });

  it('sem cota ou com erro na segunda: o tipo, sem mudanças', async () => {
    porBloco({ regra: { tipo: 'vpn' }, ...VPN });
    const expira_em = new Date(Date.now() + 3600000).toISOString();
    db().tabelas.tentativas_acesso = [{ chave: 'ia-dia:geral', total: 59, expira_em }];
    expect((await falar('oi')).body).toMatchObject({ tipo: 'vpn', tipoDetectado: 'vpn', mudancas: [], removidos: [] });
    expect(ia.recebidos).toHaveLength(1);

    db().tabelas.tentativas_acesso = [];
    ia.responder = async (pedido) => {
      if (blocoDe(pedido) === 'vpn') throw new ErroDeIa('indisponivel');
      return { ...VAZIA, tipo: 'vpn' };
    };
    expect(await falar('oi')).toMatchObject({ status: 200, body: { tipo: 'vpn', mudancas: [] } });
  });

  it('indefinido e dúvida não escolhem tipo', async () => {
    responder({ tipo: 'indefinido', pergunta: 'Qual?' });
    const r = await falar('preciso de ajuda');
    expect(r.body).toMatchObject({ tipo: null, tipoDetectado: 'indefinido', pergunta: 'Qual?', mudancas: [] });
    porBloco(VPN);
    const dois = await falar('a vpn com 198.51.100.7', { conversaId: r.body.conversaId });
    expect(dois.body.tipo).toBe('vpn');
  });

  it('conversa gravada antes dos tipos conta como regra', async () => {
    const { conversaId } = (await falar('para o SRV-TOTVS-01')).body;
    const { tipo: _t, guardadas: _g, ...antigo } = conteudoDe(conversaId);
    Object.assign(conversas()[0], cifrarLinha('ia_conversas', { conteudo: JSON.stringify(antigo) }));
    porBloco({ regra: { destino: ['NOME_1'], acao: 'negar' } });
    const r = await falar('bloqueia a vpn', { conversaId });
    expect(blocos().at(-1)).toBe('regra');
    expect(r.body).toMatchObject({ tipo: 'regra', removidos: [] });
    expect(r.body.mudancas.filter((x) => x.termo).map((x) => x.campo)).toEqual(['action']);
  });
});

describe('mudar de tipo no meio', () => {
  const comecar = async () => {
    porBloco({ regra: { destino: ['NOME_1'] } });
    return (await falar('para o SRV-TOTVS-01')).body.conversaId;
  };

  it('formulário em uso: só sugere, sem segunda chamada e sem mexer na interpretação', async () => {
    const conversaId = await comecar();
    const antes = conteudoDe(conversaId);
    porBloco({ regra: { tipo: 'vpn' } });
    const r = await falar('quero uma vpn', { conversaId });
    expect(r.body).toMatchObject({
      tipo: 'regra',
      tipoDetectado: 'vpn',
      tipoSugerido: 'vpn',
      mudancas: [],
      removidos: [],
    });
    expect(ia.recebidos).toHaveLength(2);
    const depois = conteudoDe(conversaId);
    expect(depois).toMatchObject({ tipo: 'regra', interpretacao: antes.interpretacao, guardadas: {} });
    expect(depois.mensagens).toHaveLength(2);
  });

  it('formularioIntocado: o tipo detectado vale na hora', async () => {
    const conversaId = await comecar();
    porBloco({ regra: { tipo: 'vpn' }, vpn: { peer: '198.51.100.7' } });
    const r = await falar('quero uma vpn', { conversaId, formularioIntocado: true });
    expect(r.body).toMatchObject({ tipo: 'vpn', tipoSugerido: null });
    expect(conteudoDe(conversaId).guardadas.regra.destino).toEqual(['SRV-TOTVS-01']);
  });

  it('interpretarComo trocar: relê as mensagens guardadas e volta sem perder nada', async () => {
    const conversaId = await comecar();
    porBloco({ objeto: { classe: 'ip', enderecos: ['10.0.0.9'] }, regra: { destino: ['NOME_1'] } });
    const trocar = (tipo) =>
      acao('conversarIa', { localidade: 'MATRIZ', conversaId, interpretarComo: { tipo, modo: 'trocar' } });
    const r = await trocar('objeto');
    expect(r.body).toMatchObject({ tipo: 'objeto', tipoDetectado: 'objeto', tipoSugerido: null, restantes: 10 });
    expect(de(r, 'ip').valor.ip).toBe('10.0.0.9');
    expect(JSON.parse(ia.recebidos.at(-1).mensagem)).toMatchObject({
      tipo_escolhido: 'objeto',
      mensagem_nova: 'para o NOME_1',
      interpretacao_anterior: null,
    });
    const conteudo = conteudoDe(conversaId);
    expect(conteudo).toMatchObject({ tipo: 'objeto', mensagens: ['para o SRV-TOTVS-01'] });
    expect(conteudo.guardadas.regra.destino).toEqual(['SRV-TOTVS-01']);

    await trocar('regra');
    expect(JSON.parse(ia.recebidos.at(-1).mensagem).interpretacao_anterior.destino).toEqual(['NOME_1']);
    expect(Object.keys(conteudoDe(conversaId).guardadas)).toEqual(['objeto']);
    expect(tentativas(`ia-dia:${FILHA}`)).toBe(3);
  });

  it('interpretarComo painel: só as mudanças; o pedido em andamento não muda', async () => {
    const conversaId = await comecar();
    const antes = conteudoDe(conversaId);
    porBloco({ objeto: { classe: 'ip', enderecos: ['10.0.0.9'] } });
    const r = await acao('conversarIa', {
      localidade: 'MATRIZ',
      conversaId,
      interpretarComo: { tipo: 'objeto', modo: 'painel' },
    });
    expect(r.body.tipo).toBe('regra');
    expect(de(r, 'ip')).toMatchObject({ via: 'sem_mascara', valor: { ip: '10.0.0.9', masc: '/32' } });
    expect(conteudoDe(conversaId)).toEqual(antes);
  });

  it('interpretarComo inválido = 400; conversa de outro usuário = 404; sem chamar a IA', async () => {
    const conversaId = await comecar();
    const pedir = (interpretarComo, extra = {}, tk) =>
      acao('conversarIa', { localidade: 'MATRIZ', conversaId, interpretarComo, ...extra }, tk);
    const bom = { tipo: 'vpn', modo: 'trocar' };
    for (const [ruim, extra] of [
      [{ tipo: 'fora', modo: 'trocar' }],
      [{ tipo: 'constructor', modo: 'trocar' }],
      [{ tipo: 'vpn', modo: 'x' }],
      [bom, { mensagem: 'oi' }],
      [bom, { conversaId: null }],
      [undefined],
    ]) {
      expect(await pedir(ruim, extra)).toMatchObject({ status: 400, body: { code: 'validacao' } });
    }
    expect((await pedir(bom, {}, token.ana)).status).toBe(404);
    expect(ia.recebidos).toHaveLength(1);
  });
});

describe('⚠ a chave da VPN não fica em lugar nenhum', () => {
  const CHAVE = 'Kp7!vXq9#Lm2';
  it.each([
    `psk: ${CHAVE}`,
    `pre-shared key = ${CHAVE}`,
    `preshared ${CHAVE}`,
    `chave pré-compartilhada é ${CHAVE}`,
    `chave pre-compartilhada eh ${CHAVE}`,
    `a chave da vpn é ${CHAVE}`,
    `shared secret is ${CHAVE}`,
    `segredo:\n${CHAVE}`,
    `set psksecret ${CHAVE}`,
    `${CHAVE} é a psk`,
    `senha "${CHAVE} com espaço"`,
    `fecha com o parceiro usando ${CHAVE}`,
  ])('%s', async (trecho) => {
    // A IA mal comportada devolve a mensagem inteira que recebeu, em todos os campos de texto.
    ia.responder = async (pedido) => {
      const { mensagem_nova: tudo } = JSON.parse(pedido.mensagem);
      return { ...vaziaDe(blocoDe(pedido)), tipo: 'vpn', nome: tudo, finalidade: tudo, pergunta: tudo };
    };
    const um = await falar(`vpn ipsec com 198.51.100.7, ${trecho}`);
    const dois = await falar('e a fase 2 igual', { conversaId: um.body.conversaId });
    expect([um.status, dois.status]).toEqual([200, 200]);
    const conteudo = conteudoDe(um.body.conversaId);
    expect(conteudo.mensagens[0]).toContain('[SEGREDO]');
    const tudo = JSON.stringify([ia.recebidos, um.body, dois.body, conteudo, conversas(), logs]);
    expect(tudo).not.toContain(CHAVE);
    expect(tudo).not.toContain('com espaço');
  });
});

describe('selo: objeto e VPN', () => {
  const chamado = () => decifrarLinha('tasks', db().linhas('tasks').at(-1));
  const html = () => vi.mocked(enviarEmails).mock.calls.at(-1)[0][0].html;
  const objetoNovo = { localidade: 'MATRIZ', formType: 'ip', nomeObj: 'SRV-NOVO', ip: '10.0.0.9', masc: '/32' };
  const VPN = {
    ...{ localidade: 'MATRIZ', nome: 'VPN-SUL', wan: 'port8', peer: '198.51.100.7' },
    ...{ redesLocais: 'REDE-LOJA', redesRemotas: 'REDE-SUL', interfaceLocal: 'port1', servicos: 'HTTPS' },
  };
  beforeEach(() => {
    porBloco({});
    const zona = { id: 3, nome: 'SDWAN', localidade: 'MATRIZ', empresa: PAI, tipo: 'sdwan' };
    db()
      .linhas('interfaces')
      .push(cifrarLinha('interfaces', { ...zona, membros: JSON.stringify(['port8']) }));
    db()
      .linhas('objetos')
      .push(objeto(40, 'REDE-SUL', 'set subnet 172.20.0.0 255.255.255.0'));
  });

  it.each([[undefined], [false], ['x']])('o objeto era o pedido (conversaContinua %s): encerra', async (valor) => {
    const id = (await falar('cria o SRV-NOVO')).body.conversaId;
    const r = await acao('createObjeto', { ...objetoNovo, conversaIa: id, conversaContinua: valor });
    expect(chamado()).toMatchObject({ criada_com_ia: true, ia_pedido: 'cria o SRV-NOVO' });
    expect(conversas()[0]).toMatchObject({
      tarefa_id: r.body.taskId,
      conteudo: null,
      encerrada_em: expect.any(String),
    });
    expect(html()).toContain('Criada com IA');
  });

  it('VPN: selo, e-mail e conversa encerrada', async () => {
    const id = (await falar('fecha a vpn, psk: Trovao#77')).body.conversaId;
    const r = await acao('createVpn', { ...VPN, conversaIa: id });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(chamado()).toMatchObject({ type: 'vpn', criada_com_ia: true, ia_pedido: 'fecha a vpn, psk: [SEGREDO]' });
    expect(conversas()[0]).toMatchObject({ tarefa_id: r.body.taskId, conteudo: null });
    expect(html()).toContain('Criada com IA');
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('VPN sem conversa, ou com a de outro usuário: sem selo; o script não muda', async () => {
    const id = (await falar('fecha a vpn')).body.conversaId;
    const scripts = [];
    for (const [n, [conversaIa, tk]] of [[undefined], ['nada'], [id, token.ana]].entries()) {
      const r = await acao('createVpn', { ...VPN, nome: `VPN-${n}`, conversaIa }, tk);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(chamado().criada_com_ia).toBe(false);
      expect(html()).not.toContain('Criada com IA');
      scripts.push(chamado().script.replaceAll(`VPN-${n}`, 'X').replace(/#\d+/g, '#'));
    }
    expect(new Set(scripts).size).toBe(1);
    expect(conversas()[0].encerrada_em ?? null).toBeNull();
  });

  it('o selo não afrouxa a conferência da VPN', async () => {
    const id = (await falar('fecha a vpn')).body.conversaId;
    const r = await acao('createVpn', { ...VPN, wan: 'port2', conversaIa: id });
    expect(r).toMatchObject({ status: 400, body: { code: 'wan_invalida' } });
    expect(conversas()[0].encerrada_em ?? null).toBeNull();
  });
});
