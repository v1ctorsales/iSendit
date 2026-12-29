/*
 * scripts/cripto.mjs contra o Supabase falso: backfill idempotente, prévia sem escrita, rotação, reindexação,
 * verificação, reversão e criação de Administradora.
 */
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cifrarLinha, decifrarLinha, indiceApelido } from '../server/campos-cifrados.js';
import { criarCripto, criptoPadrao, esquecerConferencia, kidDe } from '../server/cripto.js';
import { criarBancoFalso } from '../server/test/fake-supabase.js';
import { linhasCriptoChaves, textoPuroNoBanco } from '../server/test/cripto-banco.js';
import {
  backfill,
  criarAdministradora,
  decifrarTudo,
  desativarMfa,
  liberarConta,
  limparCadastros,
  listarContas,
  migrarUsuarios,
  registrarChaves,
  reindexar,
  rotacionar,
  verificar,
} from './cripto.mjs';

const PAI = 'aaaaaaaa-0000-4000-8000-00000000000a';
const db = criarBancoFalso();
const cripto = criptoPadrao;

const LEGADO = () => ({
  cripto_chaves: linhasCriptoChaves(),
  empresas: [
    { id: 1, uuid: PAI, nome: 'MSP', email: 'Noc@MSP.example', destinataria: true, senha: 'x' },
    {
      id: 2,
      uuid: 'f1',
      nome: 'Cliente',
      email: 'c@cliente.example',
      destinataria: false,
      empresaPai_uuid: PAI,
      senha: 'x',
    },
    { id: 3, uuid: 'f2', nome: 'Sem e-mail', email: null, destinataria: false, senha: 'x' },
  ],
  objetos: [
    {
      id: 10,
      nome: 'SRV',
      info: 'set subnet 10.0.0.1 255.255.255.255',
      localidade: 'M',
      empresa: PAI,
      origem: 'import',
    },
    { id: 11, nome: 'srv', info: 'set fqdn "a.com"', localidade: 'M', empresa: PAI, origem: 'import' },
  ],
  tasks: [
    {
      id: 20,
      nome: 'OBJ',
      type: 'ip',
      status: 'aberto',
      ip: '10.0.0.0',
      mascara: 24,
      fqdn: '',
      membros: '',
      descricao: null,
      observacao: 'obs',
      script: 'x'.repeat(500),
      script_formato: 'texto',
      autor: 'c@cliente.example',
    },
    {
      id: 21,
      nome: 'R',
      type: 'regrafw',
      status: 'concluido',
      porta: 'HTTPS',
      interface_origem: 'port1',
      interface_destino: 'any',
      objeto_origem: 'SRV',
      objeto_destino: 'all',
      user: 'u',
      grupo: 'g',
      script: '<span>html</span>',
      script_formato: 'html',
      autor: 'c@cliente.example',
    },
  ],
});

const claras = () => ({
  tasks: db.linhas('tasks').map((l) => decifrarLinha('tasks', l)),
  objetos: db.linhas('objetos').map((l) => decifrarLinha('objetos', l)),
  empresas: db.linhas('empresas').map((l) => decifrarLinha('empresas', l)),
});
const escritas = () => db.log.filter((l) => l.tabela && l.op !== 'select');

beforeEach(() => {
  db.reset(LEGADO());
  esquecerConferencia();
});

describe('backfill', () => {
  it('sem --aplicar não grava nada e mostra o que faria', async () => {
    const antes = structuredClone(db.tabelas);
    const r = await backfill({ supabase: db, cripto });
    expect(escritas()).toEqual([]);
    expect(db.tabelas).toEqual(antes);
    expect(r.objetos.colunas).toEqual({ nome: 2, info: 2, nome_hash: 2 });
    expect(r.empresas.colunas).toEqual({ email: 2, email_hash: 2 });
    expect(r.tasks.colunas).toMatchObject({ ip: 1, mascara: 1, mascara_cifrada: 1, script: 2, autor: 2, porta: 1 });
    expect(r.tasks.linhasAlteradas).toBe(0);
  });

  it('cifra tudo, preenche os hashes e a máscara; duas vezes = o mesmo resultado (idempotente)', async () => {
    const original = claras();
    const r1 = await backfill({ supabase: db, cripto, aplicar: true, lote: 1 });
    expect([r1.tasks.linhasAlteradas, r1.objetos.linhasAlteradas, r1.empresas.linhasAlteradas]).toEqual([2, 2, 2]);
    expect(textoPuroNoBanco(db)).toEqual([]);
    expect(db.linhas('tasks')[0]).toMatchObject({ mascara: null });
    expect(db.linhas('empresas')[0].email_hash).toBe(cripto.indiceEmail('noc@msp.example'));
    expect(db.linhas('objetos').map((o) => o.nome_hash)).toEqual([
      cripto.indiceObjeto(PAI, 'SRV'),
      cripto.indiceObjeto(PAI, 'srv'),
    ]);
    // Texto decifrado = o original (mascara volta número; e-mail volta como estava gravado).
    expect(claras()).toEqual({
      ...original,
      objetos: original.objetos.map((o, i) => ({ ...o, nome_hash: db.linhas('objetos')[i].nome_hash })),
      empresas: original.empresas.map((e, i) => ({ ...e, email_hash: db.linhas('empresas')[i].email_hash })),
    });

    const depois = structuredClone(db.tabelas);
    db.log.length = 0;
    const r2 = await backfill({ supabase: db, cripto, aplicar: true });
    expect(escritas()).toEqual([]);
    expect(db.tabelas).toEqual(depois);
    for (const t of Object.values(r2)) expect(t.colunas).toEqual({});
  });

  it('linha que mudou no meio (já cifrada por outro) é pulada, não sobrescrita', async () => {
    // Simula o servidor gravando o e-mail cifrado entre a leitura e o update do backfill.
    const update = db.from.bind(db);
    let interferiu = false;
    db.from = (tabela) => {
      const q = update(tabela);
      if (tabela === 'empresas' && !interferiu) {
        const original = q.update.bind(q);
        q.update = (valores) => {
          if (!interferiu) {
            interferiu = true;
            db.linhas('empresas')[0].email = cripto.cifrar('outro@msp.example', {
              tabela: 'empresas',
              coluna: 'email',
            });
          }
          return original(valores);
        };
      }
      return q;
    };
    const r = await backfill({ supabase: db, cripto, aplicar: true });
    db.from = update;
    expect(r.empresas.puladas).toBe(1);
    expect(decifrarLinha('empresas', db.linhas('empresas')[0]).email).toBe('outro@msp.example');
    // Uma nova rodada completa o hash que faltou.
    const r2 = await backfill({ supabase: db, cripto, aplicar: true });
    expect(r2.empresas.colunas).toEqual({ email_hash: 1 });
    expect(db.linhas('empresas')[0].email_hash).toBe(cripto.indiceEmail('outro@msp.example'));
  });

  it('impressão diferente: recusa antes de gravar', async () => {
    db.linhas('cripto_chaves').find((l) => l.kid === 'v1').impressao = '0'.repeat(64);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(backfill({ supabase: db, cripto, aplicar: true })).rejects.toMatchObject({ code: 'configuracao' });
    log.mockRestore();
    expect(escritas()).toEqual([]);
  });
});

describe('verificar', () => {
  it('acusa texto puro e hash faltando antes; tudo limpo depois do backfill', async () => {
    const antes = await verificar({ supabase: db, cripto });
    expect(antes.ok).toBe(true); // texto puro não é falha de decifração
    expect(antes.tabelas.tasks.colunas.script).toMatchObject({ textoPuro: 2, falhas: 0 });
    expect(antes.tabelas.objetos.hashFaltando).toBe(2);
    expect(antes.tabelas.empresas.hashFaltando).toBe(2);
    expect(antes.tabelas.tasks.mascaraEmTexto).toBe(1);

    await backfill({ supabase: db, cripto, aplicar: true });
    const depois = await verificar({ supabase: db, cripto });
    expect(depois.ok).toBe(true);
    for (const t of Object.values(depois.tabelas)) {
      expect(t.hashFaltando).toBe(0);
      expect(t.hashDiferente).toBe(0);
      for (const c of Object.values(t.colunas)) expect([c.textoPuro, c.falhas]).toEqual([0, 0]);
    }
    expect(depois.tabelas.tasks.colunas.script.cifrados).toEqual({ v1: 2 });
    expect(depois.impressoes).toEqual([
      { kid: 'v1', estado: 'confere' },
      { kid: 'v2', estado: 'confere' },
      { kid: 'indice', estado: 'confere' },
    ]);
  });

  it('valor que não decifra e impressão que não confere = ok false (sem imprimir valores)', async () => {
    await backfill({ supabase: db, cripto, aplicar: true });
    const linha = db.linhas('tasks')[0];
    linha.ip = linha.ip.replace('enc:v1:', 'enc:v2:');
    db.linhas('cripto_chaves').find((l) => l.kid === 'indice').impressao = '0'.repeat(64);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await verificar({ supabase: db, cripto });
    log.mockRestore();
    expect(r.ok).toBe(false);
    expect(r.tabelas.tasks.colunas.ip.falhas).toBe(1);
    expect(r.impressoes.find((i) => i.kid === 'indice').estado).toBe('NÃO CONFERE');
    expect(JSON.stringify(r)).not.toContain('10.0.0.0');
  });
});

describe('tarefa_mensagens (migration 011)', () => {
  const mensagem = (id, texto) => ({
    id,
    tarefa_id: 20,
    autor_papel: 'filha',
    autor_uuid: 'f1',
    tipo: 'mensagem',
    texto: cripto.cifrar(texto, { tabela: 'tarefa_mensagens', coluna: 'texto' }),
  });

  it('verificar, backfill, rotacionar e decifrar-tudo cobrem a conversa (nasce cifrada)', async () => {
    db.tabelas.tarefa_mensagens = [mensagem(40, 'segredo 1'), mensagem(41, 'segredo 2')];
    const v = await verificar({ supabase: db, cripto });
    expect(v.tabelas.tarefa_mensagens.colunas.texto).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 2 } });

    // Nada a fazer no backfill (sem legado), e ele não quebra.
    const b = await backfill({ supabase: db, cripto, aplicar: true });
    expect(b.tarefa_mensagens).toMatchObject({ linhas: 2, linhasAlteradas: 0, colunas: {} });

    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    const r = await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    expect(r.tarefa_mensagens.linhasAlteradas).toBe(2);
    expect(db.linhas('tarefa_mensagens').map((l) => kidDe(l.texto))).toEqual(['v2', 'v2']);
    expect(db.linhas('tarefa_mensagens').map((l) => decifrarLinha('tarefa_mensagens', l).texto)).toEqual([
      'segredo 1',
      'segredo 2',
    ]);

    const d = await decifrarTudo({ supabase: db, cripto: comV2 });
    expect(d.tarefa_mensagens.colunas).toEqual({ texto: 2 });
    expect(JSON.stringify(v)).not.toMatch(/segredo \d/);
  });
});

describe('inventário T0 (migration 016)', () => {
  const cif = (tabela, coluna, valor) => cripto.cifrar(valor, { tabela, coluna });

  it('a troca da chave de índice recalcula o hash dos apelidos da IA (025), com a Administradora da localidade', async () => {
    const hash = (c) => indiceApelido(c, PAI, 'endereco', 'Sistema Fiscal');
    db.tabelas.localidades = [{ id: 60, nome: 'M', empresa: PAI }];
    db.tabelas.ia_apelidos = [
      {
        id: 1,
        localidade_id: 60,
        tipo: 'endereco',
        termo: cif('ia_apelidos', 'termo', 'sistema-FISCAL'),
        alvo: cif('ia_apelidos', 'alvo', 'SRV'),
        termo_hash: hash(cripto),
      },
    ];
    expect((await verificar({ supabase: db, cripto })).tabelas.ia_apelidos).toMatchObject({
      linhas: 1,
      hashDiferente: 0,
    });

    const nova = criarCripto({ ...cripto.config, indice: randomBytes(32), indiceAnterior: cripto.config.indice });
    await registrarChaves({ supabase: db, cripto: nova, aplicar: true, trocarIndice: true });
    expect((await verificar({ supabase: db, cripto: nova })).tabelas.ia_apelidos.hashDiferente).toBe(1);
    const r = await reindexar({ supabase: db, cripto: nova, aplicar: true });
    expect(r.ia_apelidos.linhasAlteradas).toBe(1);
    expect(db.linhas('ia_apelidos')[0].termo_hash).toBe(hash(nova));
  });

  it('verificar, backfill, rotacionar, reindexar e decifrar-tudo cobrem membros, regras_nomes e objetos por espaço', async () => {
    db.tabelas.interfaces = [
      { id: 50, nome: 'ZONA', tipo: 'zona', membros: cif('interfaces', 'membros', '["port1","port2"]') },
      { id: 51, nome: 'port3', tipo: 'interface', membros: null },
    ];
    db.tabelas.localidades = [
      { id: 60, nome: 'M', empresa: PAI, regras_nomes: cif('localidades', 'regras_nomes', '["REGRA_SECRETA"]') },
    ];
    db.tabelas.objetos.push(
      cifrarLinha('objetos', {
        id: 12,
        nome: 'DNS',
        info: 'TCP 53',
        categoria: 'servico',
        localidade: 'M',
        empresa: PAI,
      })
    );
    const v = await verificar({ supabase: db, cripto });
    expect(v.tabelas.interfaces.colunas.membros).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 1 } });
    expect(v.tabelas.localidades.colunas.regras_nomes).toMatchObject({ textoPuro: 0, cifrados: { v1: 1 } });
    expect(v.tabelas.tasks.colunas.protocolo).toMatchObject({ textoPuro: 0 });
    // O hash do serviço é o do espaço "servico": não acusa diferença.
    expect(v.tabelas.objetos.hashDiferente).toBe(0);
    expect(JSON.stringify(v)).not.toContain('REGRA_SECRETA');

    const b = await backfill({ supabase: db, cripto, aplicar: true });
    expect(b.interfaces).toMatchObject({ linhas: 2, linhasAlteradas: 0 });
    expect(b.localidades).toMatchObject({ linhas: 1, linhasAlteradas: 0 });

    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    const r = await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    expect([r.interfaces.linhasAlteradas, r.localidades.linhasAlteradas]).toEqual([1, 1]);
    expect(decifrarLinha('localidades', db.linhas('localidades')[0]).regras_nomes).toBe('["REGRA_SECRETA"]');

    // Troca da chave de índice: o serviço ganha o hash novo NO ESPAÇO dele.
    const nova = criarCripto({ ...cripto.config, indice: randomBytes(32), indiceAnterior: cripto.config.indice });
    await registrarChaves({ supabase: db, cripto: nova, aplicar: true, trocarIndice: true });
    await reindexar({ supabase: db, cripto: nova, aplicar: true });
    const dns = db.linhas('objetos').find((o) => o.id === 12);
    expect(dns.nome_hash).toBe(nova.indiceObjeto(PAI, 'servico:DNS'));
    expect((await verificar({ supabase: db, cripto: nova })).tabelas.objetos.hashDiferente).toBe(0);

    const d = await decifrarTudo({ supabase: db, cripto: comV2 });
    expect(d.interfaces.colunas).toEqual({ membros: 1 });
    expect(d.localidades.colunas).toEqual({ regras_nomes: 1 });
  });
});

describe('VPN (migration 024)', () => {
  it('verificar, rotacionar e decifrar-tudo cobrem detalhes, vpn_nomes e vpn_info', async () => {
    const cif = (tabela, coluna, valor) => cripto.cifrar(valor, { tabela, coluna });
    db.tabelas.interfaces = [
      { id: 50, nome: 'WAN', tipo: 'sdwan', detalhes: cif('interfaces', 'detalhes', '{"w":1}') },
    ];
    db.tabelas.localidades = [{ id: 60, nome: 'M', empresa: PAI, vpn_nomes: cif('localidades', 'vpn_nomes', '[]') }];
    db.tabelas.tasks = [{ id: 70, type: 'vpn', vpn_info: cif('tasks', 'vpn_info', '{"nome":"V"}') }];
    const alvos = [
      ['interfaces', 'detalhes'],
      ['localidades', 'vpn_nomes'],
      ['tasks', 'vpn_info'],
    ];
    const v = await verificar({ supabase: db, cripto });
    for (const [tabela, coluna] of alvos) {
      expect(v.tabelas[tabela].colunas[coluna]).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 1 } });
    }
    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    const r = await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    for (const [tabela] of alvos) expect(r[tabela].linhasAlteradas).toBe(1);
    const d = await decifrarTudo({ supabase: db, cripto: comV2 });
    for (const [tabela, coluna] of alvos) expect(d[tabela].colunas).toEqual({ [coluna]: 1 });
  });
});

describe('Pedir com IA (migration 025)', () => {
  it('verificar e rotacionar cobrem as colunas novas (id uuid na conversa); decifrar-tudo só a de tasks', async () => {
    const cif = (tabela, coluna, valor) => cripto.cifrar(valor, { tabela, coluna });
    db.tabelas.tasks = [{ id: 70, type: 'regrafw', ia_pedido: cif('tasks', 'ia_pedido', 'libera o ERP') }];
    db.tabelas.ia_conversas = [1, 2, 3].map((n) => ({
      id: `cccccccc-0000-4000-8000-00000000000${n}`,
      conteudo: cif('ia_conversas', 'conteudo', '{}'),
    }));
    db.tabelas.ia_apelidos = [
      { id: 80, termo: cif('ia_apelidos', 'termo', 'erp'), alvo: cif('ia_apelidos', 'alvo', 'SRV-ERP') },
    ];
    const v = await verificar({ supabase: db, cripto, lote: 2 });
    expect(v.tabelas.tasks.colunas.ia_pedido).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 1 } });
    expect(v.tabelas.ia_conversas.colunas.conteudo).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 3 } });
    for (const c of ['termo', 'alvo']) {
      expect(v.tabelas.ia_apelidos.colunas[c]).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 1 } });
    }
    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    const r = await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    expect([r.tasks, r.ia_conversas, r.ia_apelidos].map((x) => x.linhasAlteradas)).toEqual([1, 3, 1]);
    const d = await decifrarTudo({ supabase: db, cripto: comV2 });
    expect(d.tasks.colunas).toEqual({ ia_pedido: 1 });
    expect(d).not.toHaveProperty('ia_conversas');
    expect(d).not.toHaveProperty('ia_apelidos');
  });
});

describe('rotação, reindexação e reversão', () => {
  it('rotacionar leva tudo de v1 para v2 e continua decifrando', async () => {
    await backfill({ supabase: db, cripto, aplicar: true });
    const original = claras();
    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    // A impressão de v2 já está registrada (linhasCriptoChaves registra todas as de teste).
    const r = await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    expect(r.tasks.linhasAlteradas).toBe(2);
    const kids = new Set();
    for (const t of ['tasks', 'objetos', 'empresas']) {
      for (const l of db.linhas(t)) for (const v of Object.values(l)) if (kidDe(v)) kids.add(kidDe(v));
    }
    expect([...kids]).toEqual(['v2']);
    expect(claras()).toEqual(original);
    const v = await verificar({ supabase: db, cripto: comV2 });
    expect(v.tabelas.tasks.colunas.script.cifrados).toEqual({ v2: 2 });
    // Prévia de uma segunda rotação: nada a fazer.
    const r2 = await rotacionar({ supabase: db, cripto: comV2 });
    for (const t of Object.values(r2)) expect(t.colunas).toEqual({});
  });

  it('reindexar com a chave de índice nova; registrar-chaves só troca o índice com --trocar-indice', async () => {
    await backfill({ supabase: db, cripto, aplicar: true });
    const nova = criarCripto({ ...cripto.config, indice: randomBytes(32), indiceAnterior: cripto.config.indice });
    expect((await registrarChaves({ supabase: db, cripto: nova, aplicar: true })).erros).toHaveLength(1);
    const reg = await registrarChaves({ supabase: db, cripto: nova, aplicar: true, trocarIndice: true });
    expect(reg).toMatchObject({
      erros: [],
      acoes: [
        { kid: 'v1', acao: 'igual' },
        { kid: 'indice', acao: 'substituir' },
      ],
    });

    const r = await reindexar({ supabase: db, cripto: nova, aplicar: true });
    expect([r.empresas.linhasAlteradas, r.objetos.linhasAlteradas]).toEqual([2, 2]);
    expect(db.linhas('empresas')[1].email_hash).toBe(nova.indiceEmail('c@cliente.example'));
    expect((await verificar({ supabase: db, cripto: nova })).tabelas.objetos.hashDiferente).toBe(0);
    // Durante a troca a busca acha pelo hash antigo também.
    expect(nova.indicesEmailParaBusca('c@cliente.example')).toContain(cripto.indiceEmail('c@cliente.example'));
  });

  it('decifrar-tudo volta ao texto puro (máscara em tasks.mascara); sem --aplicar não grava', async () => {
    const original = LEGADO();
    await backfill({ supabase: db, cripto, aplicar: true });
    const cifrado = structuredClone(db.tabelas);
    db.log.length = 0;
    const previa = await decifrarTudo({ supabase: db, cripto });
    expect(escritas()).toEqual([]);
    expect(db.tabelas).toEqual(cifrado);
    expect(previa.tasks.colunas).toMatchObject({ mascara: 1, mascara_cifrada: 1 });

    await decifrarTudo({ supabase: db, cripto, aplicar: true });
    const semHash = (linhas, hash) => linhas.map(({ [hash]: _h, ...l }) => l);
    expect(db.linhas('tasks').map(({ mascara_cifrada: _m, ...l }) => l)).toEqual(original.tasks);
    expect(db.linhas('tasks')[0].mascara).toBe(24);
    expect(semHash(db.linhas('objetos'), 'nome_hash')).toEqual(original.objetos);
    expect(semHash(db.linhas('empresas'), 'email_hash')).toEqual(original.empresas);
  });
});

describe('registrar-chaves', () => {
  it('banco vazio: prévia não grava; --aplicar grava a ativa e o índice; de novo = igual', async () => {
    db.tabelas.cripto_chaves = [];
    expect(await registrarChaves({ supabase: db, cripto })).toMatchObject({
      erros: [],
      acoes: [
        { kid: 'v1', acao: 'inserir' },
        { kid: 'indice', acao: 'inserir' },
      ],
    });
    expect(db.linhas('cripto_chaves')).toEqual([]);
    await registrarChaves({ supabase: db, cripto, aplicar: true });
    expect(db.linhas('cripto_chaves').map((l) => l.kid)).toEqual(['v1', 'indice']);
    expect(JSON.stringify(db.linhas('cripto_chaves'))).not.toContain(cripto.config.chaves.get('v1').toString('base64'));
    expect((await registrarChaves({ supabase: db, cripto, aplicar: true })).acoes.map((a) => a.acao)).toEqual([
      'igual',
      'igual',
    ]);
  });

  it('impressão existente diferente: aborta sem gravar nada', async () => {
    const outra = criarCripto({ ...cripto.config, chaves: new Map([['v1', randomBytes(32)]]) });
    const antes = structuredClone(db.linhas('cripto_chaves'));
    const r = await registrarChaves({ supabase: db, cripto: outra, aplicar: true, trocarIndice: true });
    expect(r.erros).toEqual(['a impressão registrada de "v1" é DIFERENTE da chave deste ambiente (nada foi gravado)']);
    expect(db.linhas('cripto_chaves')).toEqual(antes);
  });
});

describe('criar-administradora', () => {
  it('cria a Pai com e-mail cifrado, hash e bcrypt, e o proprietário (012); prévia não grava', async () => {
    const args = { supabase: db, cripto, nome: ' MSP Nova ', email: ' Noc@Nova.example ', nomeUsuario: ' Ana ' };
    expect(await criarAdministradora(args)).toEqual({ criada: false });
    expect(db.linhas('empresas')).toHaveLength(3);
    expect(db.linhas('usuarios')).toHaveLength(0);

    const r = await criarAdministradora({ ...args, senha: 'senha-forte', aplicar: true });
    expect(r.criada).toBe(true);
    const nova = db.linhas('empresas').at(-1);
    expect(nova).toMatchObject({ nome: 'MSP Nova', destinataria: true, convite_pendente: false });
    expect(nova.email).toMatch(/^enc:v1:/);
    expect(nova.email_hash).toBe(cripto.indiceEmail('noc@nova.example'));
    expect(decifrarLinha('empresas', nova).email).toBe('noc@nova.example');
    expect(bcrypt.compareSync('senha-forte', nova.senha)).toBe(true);

    const [dono] = db.linhas('usuarios');
    expect(dono).toMatchObject({
      id: nova.uuid,
      empresa_uuid: nova.uuid,
      nome: 'Ana',
      perfil: 'admin',
      dono: true,
      convite_pendente: false,
      email_hash: nova.email_hash,
      senha: nova.senha,
    });
    expect(decifrarLinha('usuarios', dono).email).toBe('noc@nova.example');
    expect(textoPuroNoBanco(db, { ignorar: { tasks: [20, 21], objetos: [10, 11], empresas: [1, 2, 3] } })).toEqual([]);
  });

  it('sem --nome-usuario = erro, nada gravado; e-mail de um usuário = em uso', async () => {
    await expect(
      criarAdministradora({
        supabase: db,
        cripto,
        nome: 'X',
        email: 'x@x.example',
        senha: 'senha-forte',
        aplicar: true,
      })
    ).rejects.toThrow('--nome-usuario');
    expect(db.linhas('empresas')).toHaveLength(3);
    await backfill({ supabase: db, cripto, aplicar: true });
    await migrarUsuarios({ supabase: db, cripto, aplicar: true });
    db.linhas('usuarios').push({
      id: 'u-extra',
      empresa_uuid: PAI,
      email: cripto.cifrar('pessoa@msp.example', { tabela: 'usuarios', coluna: 'email' }),
      email_hash: cripto.indiceEmail('pessoa@msp.example'),
      perfil: 'analista',
    });
    await expect(
      criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'Pessoa@MSP.example', nomeUsuario: 'Y' })
    ).rejects.toThrow('já é usado');
  });

  it('e-mail em uso (cifrado ou legado, sem diferenciar maiúsculas), e-mail ou senha inválidos = erro', async () => {
    await expect(
      criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'NOC@msp.example', nomeUsuario: 'Y' })
    ).rejects.toThrow('esse e-mail já é usado por outra empresa');
    await backfill({ supabase: db, cripto, aplicar: true });
    await expect(
      criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'noc@MSP.example', nomeUsuario: 'Y' })
    ).rejects.toThrow('esse e-mail já é usado por outra empresa');
    await expect(
      criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'sem-arroba', nomeUsuario: 'Y' })
    ).rejects.toThrow('informe um --email válido');
    await expect(
      criarAdministradora({
        supabase: db,
        cripto,
        nome: 'X',
        email: 'a@b.example',
        nomeUsuario: 'Y',
        senha: '123',
        aplicar: true,
      })
    ).rejects.toThrow('de 8 a 200');
    await expect(
      criarAdministradora({
        supabase: db,
        cripto,
        nome: 'X',
        email: 'a@b.example',
        nomeUsuario: 'Y',
        senha: 'senhaforte1',
        aplicar: true,
      })
    ).rejects.toThrow('caractere especial');
  });
});

describe('migrar-usuarios (012)', () => {
  const prontas = async () => {
    await backfill({ supabase: db, cripto, aplicar: true });
    db.log.length = 0;
  };

  it('prévia: conta, lista as puladas e não grava nada', async () => {
    await prontas();
    const r = await migrarUsuarios({ supabase: db, cripto });
    expect(r).toMatchObject({ empresas: 3, existentes: 0, aMigrar: 2, migradas: 0, semProprietario: 1 });
    expect(r.puladas).toEqual([{ uuid: 'f2', nome: 'Sem e-mail', motivo: 'sem_email' }]);
    expect(escritas()).toEqual([]);
    expect(db.linhas('usuarios')).toHaveLength(0);
  });

  it('aplica: proprietário com id = uuid, e-mail recifrado com o AAD de usuarios, mesmo hash e senha', async () => {
    await prontas();
    db.linhas('empresas')[1].convite_pendente = true;
    db.linhas('empresas')[1].convite_enviado_em = '2026-12-01T00:00:00Z';
    db.linhas('empresas')[1].idioma = 'en';
    const r = await migrarUsuarios({ supabase: db, cripto, aplicar: true, lote: 1 });
    expect(r).toMatchObject({ aMigrar: 2, migradas: 2, semProprietario: 1 });
    const [pai, cliente] = db.linhas('usuarios');
    const empresa = db.linhas('empresas')[0];
    expect(pai).toMatchObject({
      id: PAI,
      empresa_uuid: PAI,
      nome: null,
      perfil: 'admin',
      dono: true,
      email_hash: empresa.email_hash,
      senha: 'x',
      convite_pendente: false,
    });
    expect(pai.email).not.toBe(empresa.email);
    // O e-mail vai como estava na empresa (o hash é do e-mail normalizado, então o login não diferencia maiúsculas).
    expect(decifrarLinha('usuarios', pai).email).toBe('Noc@MSP.example');
    expect(cliente).toMatchObject({
      id: 'f1',
      convite_pendente: true,
      convite_enviado_em: '2026-12-01T00:00:00Z',
      idioma: 'en',
    });
    // O e-mail do usuário não decifra com o AAD de empresas (colunas diferentes).
    expect(() => cripto.decifrar(pai.email, { tabela: 'empresas', coluna: 'email' })).toThrow();
  });

  it('idempotente: rodar de novo não duplica nem altera um usuário existente', async () => {
    await prontas();
    await migrarUsuarios({ supabase: db, cripto, aplicar: true });
    db.linhas('usuarios')[0].nome = 'Ana';
    const r = await migrarUsuarios({ supabase: db, cripto, aplicar: true });
    expect(r).toMatchObject({ existentes: 2, aMigrar: 0, migradas: 0 });
    expect(db.linhas('usuarios')).toHaveLength(2);
    expect(db.linhas('usuarios')[0].nome).toBe('Ana');
  });

  it('empresa sem email_hash (antes do backfill) é pulada com o motivo', async () => {
    const r = await migrarUsuarios({ supabase: db, cripto, aplicar: true });
    expect(r.migradas).toBe(0);
    expect(r.puladas.map((p) => p.motivo).sort()).toEqual(['sem_email', 'sem_hash', 'sem_hash']);
    expect(JSON.stringify(r)).not.toContain('example');
  });

  it('verificar e reindexar tratam usuarios como empresas (índice de e-mail)', async () => {
    await prontas();
    await migrarUsuarios({ supabase: db, cripto, aplicar: true });
    const v = await verificar({ supabase: db, cripto });
    expect(v.tabelas.usuarios).toMatchObject({ linhas: 2, hashFaltando: 0, hashDiferente: 0 });
    expect(v.tabelas.usuarios.colunas.email).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 2 } });
    db.linhas('usuarios')[0].email_hash = 'errado';
    expect((await verificar({ supabase: db, cripto })).tabelas.usuarios.hashDiferente).toBe(1);
    const r = await reindexar({ supabase: db, cripto, aplicar: true });
    expect(r.usuarios).toBeDefined();
    expect(db.linhas('usuarios')[0].email_hash).toBe(cripto.indiceEmail('noc@msp.example'));
  });
});

describe('contas e período de teste (013)', () => {
  const AGORA = new Date('2026-12-05T12:00:00Z');
  const DIA = 24 * 60 * 60 * 1000;
  const antes = (dias) => new Date(AGORA.getTime() - dias * DIA).toISOString();
  const CLI = 'cccccccc-0000-4000-8000-00000000000c';
  const CAD = 'dddddddd-0000-4000-8000-00000000000d'; // cadastro nunca confirmado, antigo
  const NOVO = 'eeeeeeee-0000-4000-8000-00000000000e'; // cadastro nunca confirmado, recente
  const REENV = 'ffffffff-0000-4000-8000-00000000000f'; // cadastro antigo com link reenviado há pouco

  const usuarioLinha = (id, empresa, email, extra = {}) =>
    cifrarLinha('usuarios', {
      id,
      empresa_uuid: empresa,
      email,
      senha: 'x',
      perfil: 'admin',
      dono: true,
      convite_pendente: false,
      convite_enviado_em: null,
      ...extra,
    });
  const cadastro = (id, uuid, criada) => ({
    id,
    uuid,
    nome: `Cad ${id}`,
    destinataria: true,
    origem: 'cadastro',
    plano: 'teste',
    acesso_ate: null,
    created_at: criada,
  });

  beforeEach(() => {
    db.reset({
      cripto_chaves: linhasCriptoChaves(),
      empresas: [
        {
          id: 1,
          uuid: PAI,
          nome: 'MSP',
          destinataria: true,
          origem: 'manual',
          plano: null,
          acesso_ate: null,
          created_at: antes(100),
        },
        {
          id: 2,
          uuid: CLI,
          nome: 'Cliente',
          destinataria: false,
          empresaPai_uuid: PAI,
          origem: 'convite',
          created_at: antes(50),
        },
        cadastro(3, CAD, antes(40)),
        cadastro(4, NOVO, antes(3)),
        cadastro(5, REENV, antes(40)),
      ],
      usuarios: [
        usuarioLinha(PAI, PAI, 'noc@msp.example'),
        usuarioLinha('u-ana', PAI, 'ana@msp.example', { dono: false, perfil: 'analista' }),
        usuarioLinha(CLI, CLI, 'c@cliente.example'),
        usuarioLinha(CAD, CAD, 'cad@x.example', { convite_pendente: true, convite_enviado_em: antes(40) }),
        usuarioLinha(NOVO, NOVO, 'novo@x.example', { convite_pendente: true, convite_enviado_em: antes(3) }),
        usuarioLinha(REENV, REENV, 'reenv@x.example', { convite_pendente: true, convite_enviado_em: antes(2) }),
      ],
    });
    esquecerConferencia();
  });

  it('liberar-conta acha pela e-mail de qualquer usuário; prévia não grava; aplica', async () => {
    const args = { supabase: db, cripto, email: 'ANA@msp.example', plano: 'pro', ate: '2027-01-31', agora: AGORA };
    const previa = await liberarConta(args);
    expect(previa).toMatchObject({ uuid: PAI, aplicado: false, depois: { plano: 'pro' } });
    expect(db.linhas('empresas')[0].plano).toBeNull();
    const r = await liberarConta({ ...args, aplicar: true });
    expect(r.aplicado).toBe(true);
    expect(db.linhas('empresas')[0]).toMatchObject({ plano: 'pro', acesso_ate: '2027-02-01T02:59:59.999Z' });
    await liberarConta({ ...args, ate: undefined, semLimite: true, aplicar: true });
    expect(db.linhas('empresas')[0]).toMatchObject({ plano: 'pro', acesso_ate: null });
  });

  it('liberar-conta recusa cliente, --ate no passado, plano inválido e sem prazo', async () => {
    const base = { supabase: db, cripto, plano: 'pro', semLimite: true, agora: AGORA, aplicar: true };
    await expect(liberarConta({ ...base, email: 'c@cliente.example' })).rejects.toThrow(/cliente/);
    await expect(
      liberarConta({ ...base, email: 'noc@msp.example', semLimite: false, ate: '2026-12-01' })
    ).rejects.toThrow(/passado/);
    await expect(liberarConta({ ...base, email: 'noc@msp.example', plano: 'ouro' })).rejects.toThrow(/plano/);
    await expect(liberarConta({ ...base, email: 'noc@msp.example', semLimite: false })).rejects.toThrow(/--ate/);
    await expect(liberarConta({ ...base, email: 'ninguem@x.example' })).rejects.toThrow(/nenhum usuário/);
    expect(db.linhas('empresas')[0].plano).toBeNull();
  });

  it('desativar-mfa: prévia não grava; com --aplicar desliga, derruba as sessões e registra; nunca devolve o segredo', async () => {
    const dono = () => db.linhas('usuarios').find((u) => u.id === PAI);
    const args = { supabase: db, cripto, email: 'NOC@msp.example' };
    await expect(desativarMfa({ ...args, aplicar: true })).rejects.toThrow(/não está ativa/);
    Object.assign(dono(), cifrarLinha('usuarios', { mfa_segredo: 'SEGREDOSEGREDO' }), {
      mfa_ativado_em: antes(1),
      sessao_versao: 1,
    });
    db.tabelas.usuario_mfa_codigos = [{ id: 1, usuario_id: PAI, codigo_hash: 'a'.repeat(64), usado_em: null }];
    const foto = JSON.stringify(db.tabelas);
    const previa = await desativarMfa(args);
    expect(previa).toMatchObject({ id: PAI, dono: true, aplicado: false });
    expect(JSON.stringify(db.tabelas)).toBe(foto);

    const r = await desativarMfa({ ...args, aplicar: true });
    expect(r).toMatchObject({ aplicado: true, eventoGravado: true });
    expect(dono()).toMatchObject({ mfa_segredo: null, mfa_ativado_em: null, sessao_versao: 2 });
    expect(db.linhas('usuario_mfa_codigos')).toEqual([]);
    expect(db.linhas('eventos_seguranca')).toMatchObject([{ usuario_id: PAI, tipo: 'mfa_desativada_admin' }]);
    expect(JSON.stringify([previa, r])).not.toMatch(/SEGREDO|enc:v/);
    await expect(desativarMfa({ ...args, email: 'ninguem@x.example' })).rejects.toThrow(/nenhum usuário/);
  });

  it('verificar e rotacionar cobrem o mfa_segredo', async () => {
    const dono = () => db.linhas('usuarios').find((u) => u.id === PAI);
    Object.assign(dono(), cifrarLinha('usuarios', { mfa_segredo: 'SEGREDOSEGREDO' }));
    const v = await verificar({ supabase: db, cripto });
    expect(v.tabelas.usuarios.colunas.mfa_segredo).toMatchObject({ textoPuro: 0, falhas: 0, cifrados: { v1: 1 } });
    const comV2 = criarCripto({ ...cripto.config, ativa: 'v2' });
    await rotacionar({ supabase: db, cripto: comV2, aplicar: true });
    expect(kidDe(dono().mfa_segredo)).toBe('v2');
    expect(decifrarLinha('usuarios', dono()).mfa_segredo).toBe('SEGREDOSEGREDO');
  });

  it('listar-contas: administradoras com estado, contagens e e-mail mascarado; filtros', async () => {
    db.linhas('empresas')[0].acesso_ate = antes(1);
    const todas = await listarContas({ supabase: db, cripto, agora: AGORA });
    expect(todas.map((c) => c.uuid)).toEqual([PAI, CAD, REENV, NOVO]);
    expect(todas[0]).toMatchObject({ estado: 'expirada', usuarios: 2, clientes: 1, email: 'no***@msp.example' });
    expect(JSON.stringify(todas)).not.toContain('noc@msp.example');
    expect((await listarContas({ supabase: db, cripto, expiradas: true, agora: AGORA })).map((c) => c.uuid)).toEqual([
      PAI,
    ]);
    expect(
      (await listarContas({ supabase: db, cripto, naoConfirmadas: true, agora: AGORA })).map((c) => c.uuid)
    ).toEqual([CAD, REENV, NOVO]);
  });

  it('limpar-cadastros: mínimo de 8 dias; só cadastros nunca confirmados e antigos; prévia não apaga', async () => {
    await expect(limparCadastros({ supabase: db, dias: 7, agora: AGORA })).rejects.toThrow(/8/);
    const previa = await limparCadastros({ supabase: db, dias: 30, agora: AGORA });
    expect(previa.candidatas.map((c) => c.uuid)).toEqual([CAD]);
    expect(db.linhas('empresas')).toHaveLength(5);
    const r = await limparCadastros({ supabase: db, dias: 30, aplicar: true, agora: AGORA });
    expect(r.apagadas).toBe(1);
    expect(db.linhas('empresas').map((e) => e.uuid)).toEqual([PAI, CLI, NOVO, REENV]);
    expect(db.linhas('usuarios').some((u) => u.empresa_uuid === CAD)).toBe(false);
    // Confirmado (teste começou) nunca entra, mesmo antigo.
    Object.assign(
      db.linhas('empresas').find((e) => e.uuid === REENV),
      { acesso_ate: antes(-5) }
    );
    db.linhas('usuarios').find((u) => u.id === REENV).convite_enviado_em = antes(40);
    expect((await limparCadastros({ supabase: db, dias: 8, agora: AGORA })).candidatas).toEqual([]);
  });
});
