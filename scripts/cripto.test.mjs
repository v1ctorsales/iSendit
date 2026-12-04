/*
 * scripts/cripto.mjs contra o Supabase falso: backfill idempotente, prévia sem escrita, rotação, reindexação,
 * verificação, reversão e criação de Administradora.
 */
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decifrarLinha } from '../server/campos-cifrados.js';
import { criarCripto, criptoPadrao, esquecerConferencia, kidDe } from '../server/cripto.js';
import { criarBancoFalso } from '../server/test/fake-supabase.js';
import { linhasCriptoChaves, textoPuroNoBanco } from '../server/test/cripto-banco.js';
import {
  backfill,
  criarAdministradora,
  decifrarTudo,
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
    expect(JSON.stringify(v)).not.toContain('segredo');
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
  it('cria a Pai com e-mail cifrado, hash e bcrypt; prévia não grava', async () => {
    const args = { supabase: db, cripto, nome: ' MSP Nova ', email: ' Noc@Nova.example ' };
    expect(await criarAdministradora(args)).toEqual({ criada: false });
    expect(db.linhas('empresas')).toHaveLength(3);

    const r = await criarAdministradora({ ...args, senha: 'senha-forte', aplicar: true });
    expect(r.criada).toBe(true);
    const nova = db.linhas('empresas').at(-1);
    expect(nova).toMatchObject({ nome: 'MSP Nova', destinataria: true, convite_pendente: false });
    expect(nova.email).toMatch(/^enc:v1:/);
    expect(nova.email_hash).toBe(cripto.indiceEmail('noc@nova.example'));
    expect(decifrarLinha('empresas', nova).email).toBe('noc@nova.example');
    expect(bcrypt.compareSync('senha-forte', nova.senha)).toBe(true);
  });

  it('e-mail em uso (cifrado ou legado, sem diferenciar maiúsculas), e-mail ou senha inválidos = erro', async () => {
    await expect(criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'NOC@msp.example' })).rejects.toThrow(
      'esse e-mail já é usado por outra empresa'
    );
    await backfill({ supabase: db, cripto, aplicar: true });
    await expect(criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'noc@MSP.example' })).rejects.toThrow(
      'esse e-mail já é usado por outra empresa'
    );
    await expect(criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'sem-arroba' })).rejects.toThrow(
      'informe um --email válido'
    );
    await expect(
      criarAdministradora({ supabase: db, cripto, nome: 'X', email: 'a@b.example', senha: '123', aplicar: true })
    ).rejects.toThrow('de 6 a 200');
  });
});
