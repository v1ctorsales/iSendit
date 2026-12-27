/*
 * T1, fase 1: perfis de segurança na regra. A importação grava os perfis (por categoria) e o modo NGFW da localidade;
 * createRegra aceita `perfis` (individuais ou Profile Group), confere tudo no servidor (só accept, localidade
 * profile-based, nomes do inventário da localidade na categoria certa, AV/Web proxy só com inspeção proxy) e grava
 * `tasks.perfis` cifrado. Supabase falso em memória (importar_config_t1 reescrita em JS).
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
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { inventarioDeRegra } from '../test/inventario-regra.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import localidades from '../../api/localidades.js';
import objetos from '../../api/objetos.js';
import tasks from '../../api/tasks.js';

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

const lerFixture = (nome) => fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', nome), 'utf8');
const CONFIG_T0 = lerFixture('config-t0.txt');
const CONFIG_T1 = lerFixture('config-t1.txt');
const CONFIG_T1_POLICY = CONFIG_T1.replace(
  '    set gui-dns-database enable',
  '    set ngfw-mode policy-based\n    set gui-dns-database enable'
);
/** A T0 + perfis com nomes que só existem na localidade OUTRA. */
const CONFIG_OUTRA = `${CONFIG_T0}
config firewall ssl-ssh-profile
    edit "SSL_SO_OUTRA"
    next
end
config antivirus profile
    edit "AV_SO_OUTRA"
    next
end
`;

const importar = (localidade, conteudo) =>
  chamar(localidades, { body: { type: 'import', localidade, conteudo }, token: token.paiA });

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  // NULA: inventário de regra (com serviços) e um perfil, mas importada antes da T1 (ngfw_modo null).
  const nula = inventarioDeRegra(PAI_A, 'NULA');
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 12, nome: 'OUTRA', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 13, nome: 'POLICY', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 14, nome: 'NULA', empresa: PAI_A, filha_uuid: FILHA_A, ngfw_modo: null },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
    ],
    interfaces: nula.interfaces,
    objetos: [
      ...nula.objetos,
      cifrarLinha('objetos', {
        id: 8001,
        nome: 'certificate-inspection',
        info: null,
        categoria: 'perfil_ssl',
        localidade: 'NULA',
        empresa: PAI_A,
        origem: 'import',
      }),
      cifrarLinha('objetos', {
        id: 8002,
        nome: 'default',
        info: 'flow',
        categoria: 'perfil_av',
        localidade: 'NULA',
        empresa: PAI_A,
        origem: 'import',
      }),
    ],
    tasks: [],
  });
  esquecerConferencia();
  emails.length = 0;
  for (const [localidade, conteudo] of [
    ['MATRIZ', CONFIG_T1],
    ['OUTRA', CONFIG_OUTRA],
    ['POLICY', CONFIG_T1_POLICY],
  ]) {
    expect((await importar(localidade, conteudo)).status).toBe(200);
  }
});

afterEach(() => vi.restoreAllMocks());

/** Regra válida no inventário do config-t1.txt (o mesmo da T0). */
const REGRA = {
  type: 'createRegra',
  nomeRegra: 'REGRA-COM-PERFIS',
  interfaceOrigem: 'ZONA_LAN',
  interfaceDestino: 'SDWAN-INET',
  objetoorigem: 'REDE_LAN',
  objetodestino: 'all',
  porta: 'HTTPS',
  action: 'accept',
  nat: 'enable',
  localidade: 'MATRIZ',
};

const INDIVIDUAIS = {
  tipo: 'individual',
  inspecao: 'flow',
  ssl: 'certificate-inspection',
  av: 'default',
  web: 'default',
  dns: 'default',
  app: 'APP_BLOQUEIO',
  ips: 'IPS_SERVIDORES',
};

const criar = (extra = {}, tk = token.filhaA) => chamar(tasks, { body: { ...REGRA, ...extra }, token: tk });
const linhaDe = (taskId) =>
  db()
    .linhas('tasks')
    .find((t) => t.id === taskId);

/** Toda recusa: nada gravado e nenhum e-mail. */
async function recusa(extra, esperado) {
  const antes = db().linhas('tasks').length;
  const r = await criar(extra);
  expect(r).toMatchObject(esperado);
  expect(db().linhas('tasks')).toHaveLength(antes);
  expect(emails).toHaveLength(0);
  return r;
}

describe('importação T1: perfis e modo NGFW', () => {
  it('responde as contagens das 7 categorias, o modo lido e se system settings veio', async () => {
    const r = await importar('MATRIZ', CONFIG_T1);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      ngfwModo: 'profile-based',
      settingsPresente: true,
      contagem: { gruposPerfis: 2, perfisSsl: 3, perfisAv: 3, perfisWeb: 2, perfisDns: 2, perfisApp: 2, perfisIps: 2 },
    });
    expect(db().log.filter((l) => l.rpc === 'importar_config_nat')).not.toHaveLength(0);
    // Nenhum nome de perfil na resposta: só números.
    expect(JSON.stringify(r.body)).not.toMatch(/APP_BLOQUEIO|PG_PADRAO|SSL_CUSTOM/);
  });

  it('grava o modo NGFW na localidade e os perfis com a categoria e o info, cifrados', async () => {
    const loc = (nome) =>
      db()
        .linhas('localidades')
        .find((l) => l.empresa === PAI_A && l.nome === nome);
    expect(loc('MATRIZ').ngfw_modo).toBe('profile-based');
    expect(loc('POLICY').ngfw_modo).toBe('policy-based');
    // Arquivo sem system settings: o padrão.
    expect(loc('OUTRA').ngfw_modo).toBe('profile-based');
    expect(loc('NULA').ngfw_modo).toBeNull();

    const perfis = db()
      .linhas('objetos')
      .filter((o) => o.empresa === PAI_A && o.localidade === 'MATRIZ' && /perfil|grupo_perfis/.test(o.categoria))
      .map((o) => claro('objetos', o));
    expect(perfis).toHaveLength(16);
    expect(perfis.find((o) => o.categoria === 'perfil_av' && o.nome === 'AV_PROXY').info).toBe('proxy');
    // "default" em 5 categorias: 5 linhas, uma por espaço de nomes.
    expect(
      perfis
        .filter((o) => o.nome === 'default')
        .map((o) => o.categoria)
        .sort()
    ).toEqual(['perfil_app', 'perfil_av', 'perfil_dns', 'perfil_ips', 'perfil_web'].sort());
    expect(textoPuroNoBanco(db())).toEqual([]);
  });

  it('objetos.list filtra pelas categorias novas; inventarioStatus traz ngfwModo e temPerfis', async () => {
    const lista = await chamar(objetos, {
      body: { type: 'list', localidade: 'MATRIZ', categorias: ['perfil_web'] },
      token: token.filhaA,
    });
    expect(lista.body).toEqual([
      { nome: 'default', info: 'flow', categoria: 'perfil_web' },
      { nome: 'WF_PROXY', info: 'proxy', categoria: 'perfil_web' },
    ]);
    const status = (localidade) =>
      chamar(localidades, { body: { type: 'inventarioStatus', localidade }, token: token.filhaA });
    expect((await status('MATRIZ')).body).toMatchObject({ ngfwModo: 'profile-based', temPerfis: true });
    expect((await status('POLICY')).body).toMatchObject({ ngfwModo: 'policy-based', temPerfis: true });
    expect((await status('OUTRA')).body).toMatchObject({ ngfwModo: 'profile-based', temPerfis: true });
    expect((await status('NULA')).body).toMatchObject({ ngfwModo: null, temPerfis: true });
  });
});

describe('createRegra com perfis individuais', () => {
  it('todos os perfis (flow): grava tasks.perfis cifrado, script com as linhas e o get devolve os perfis', async () => {
    const r = await criar({ perfis: INDIVIDUAIS });
    expect(r.status).toBe(200);
    const linha = linhaDe(r.body.taskId);
    expect(linha.perfis).toMatch(/^enc:v/);
    expect(JSON.parse(claro('tasks', linha).perfis)).toEqual(INDIVIDUAIS);
    expect(textoPuroNoBanco(db())).toEqual([]);

    const script = claro('tasks', linha).script;
    expect(script).toContain(
      [
        '    set utm-status enable',
        '    set inspection-mode flow',
        '    set ssl-ssh-profile "certificate-inspection"',
        '    set av-profile "default"',
        '    set webfilter-profile "default"',
        '    set dnsfilter-profile "default"',
        '    set application-list "APP_BLOQUEIO"',
        '    set ips-sensor "IPS_SERVIDORES"',
        '    set nat "enable"',
      ].join('\n')
    );

    // Todos que veem o chamado recebem os perfis (Administradora e cliente).
    for (const tk of [token.paiA, token.filhaA]) {
      const get = await chamar(tasks, { body: { type: 'get', taskId: r.body.taskId }, token: tk });
      expect(get.body.task.perfis).toEqual(INDIVIDUAIS);
    }

    // O e-mail para a Administradora traz os perfis nos detalhes.
    expect(emails).toHaveLength(1);
    expect(emails[0].html).toContain('Perfis de segurança');
    expect(emails[0].html).toContain('APP_BLOQUEIO');
    expect(emails[0].html).toContain('IPS_SERVIDORES');
  });

  it('só os escolhidos entram (normalizado): vazios e chaves estranhas saem', async () => {
    const r = await criar({
      perfis: { tipo: 'individual', ssl: 'SSL_CUSTOM', av: '', ips: 'default', grupo: 'PG_PADRAO', senha: 'x' },
    });
    expect(r.status).toBe(200);
    const linha = claro('tasks', linhaDe(r.body.taskId));
    // Sem inspecao = flow (padrão).
    expect(JSON.parse(linha.perfis)).toEqual({
      tipo: 'individual',
      inspecao: 'flow',
      ssl: 'SSL_CUSTOM',
      ips: 'default',
    });
    expect(linha.script).toContain('    set ips-sensor "default"');
    expect(linha.script).not.toMatch(/av-profile|webfilter-profile|dnsfilter-profile|application-list|profile-group/);
  });

  it('proxy: AV e Web Filter proxy valem com a inspeção proxy', async () => {
    const perfis = { tipo: 'individual', inspecao: 'proxy', ssl: 'deep-inspection', av: 'AV_PROXY', web: 'WF_PROXY' };
    const r = await criar({ perfis });
    expect(r.status).toBe(200);
    const script = claro('tasks', linhaDe(r.body.taskId)).script;
    expect(script).toContain('    set inspection-mode proxy');
    expect(script).toContain('    set av-profile "AV_PROXY"');
    // Perfil flow também vale no modo proxy.
    expect((await criar({ nomeRegra: 'R2', perfis: { ...perfis, av: 'AV_FLOW' } })).status).toBe(200);
  });

  it('400 perfil_proxy: AV ou Web Filter proxy com inspeção flow', async () => {
    const r = await recusa(
      {
        perfis: {
          tipo: 'individual',
          inspecao: 'flow',
          ssl: 'certificate-inspection',
          av: 'AV_PROXY',
          web: 'WF_PROXY',
        },
      },
      { status: 400, body: { code: 'perfil_proxy' } }
    );
    expect(r.body.campos).toEqual([
      { campo: 'perfis.av', nomes: ['AV_PROXY'] },
      { campo: 'perfis.web', nomes: ['WF_PROXY'] },
    ]);
    expect(r.body.message).toBe('Perfis proxy só podem ser usados com o modo de inspeção proxy: AV_PROXY, WF_PROXY.');
  });

  it('400 validacao: SSL obrigatório; só SSL não basta; inspeção fora da lista; quebra de linha', async () => {
    await recusa({ perfis: { tipo: 'individual', av: 'default' } }, { status: 400, body: { code: 'validacao' } });
    const soSsl = await recusa(
      { perfis: { tipo: 'individual', ssl: 'certificate-inspection' } },
      { status: 400, body: { code: 'validacao' } }
    );
    expect(soSsl.body.message).toMatch(/ao menos um perfil além da inspeção SSL\/SSH/);
    await recusa(
      { perfis: { ...INDIVIDUAIS, inspecao: 'deep' } },
      { status: 400, body: { code: 'validacao', message: 'O modo de inspeção deve ser flow ou proxy.' } }
    );
    await recusa(
      { perfis: { ...INDIVIDUAIS, ips: 'a\nset action deny' } },
      { status: 400, body: { code: 'validacao' } }
    );
    await recusa({ perfis: { tipo: 'outro' } }, { status: 400, body: { code: 'validacao' } });
  });

  it('400 objeto_inexistente: perfil de outra localidade, de outra categoria ou com outra caixa', async () => {
    const r = await recusa(
      { perfis: { tipo: 'individual', ssl: 'SSL_SO_OUTRA', av: 'AV_SO_OUTRA', ips: 'APP_BLOQUEIO', app: 'Default' } },
      { status: 400, body: { code: 'objeto_inexistente' } }
    );
    expect(r.body.campos).toEqual([
      { campo: 'perfis.ssl', nomes: ['SSL_SO_OUTRA'] },
      { campo: 'perfis.av', nomes: ['AV_SO_OUTRA'] },
      { campo: 'perfis.app', nomes: ['Default'] },
      { campo: 'perfis.ips', nomes: ['APP_BLOQUEIO'] },
    ]);
    // Na localidade dela, os mesmos perfis valem.
    expect(
      (await criar({ localidade: 'OUTRA', perfis: { tipo: 'individual', ssl: 'SSL_SO_OUTRA', av: 'AV_SO_OUTRA' } }))
        .status
    ).toBe(200);
  });
});

describe('createRegra com Profile Group', () => {
  it('grava e gera utm-status + profile-type group + profile-group, sem inspection-mode nem ssl-ssh-profile', async () => {
    const r = await criar({ perfis: { tipo: 'grupo', grupo: 'PG_PADRAO', ssl: 'certificate-inspection', av: 'x' } });
    expect(r.status).toBe(200);
    const linha = claro('tasks', linhaDe(r.body.taskId));
    expect(JSON.parse(linha.perfis)).toEqual({ tipo: 'grupo', grupo: 'PG_PADRAO' });
    expect(linha.script).toContain(
      '    set utm-status enable\n    set profile-type group\n    set profile-group "PG_PADRAO"\n    set nat "enable"'
    );
    expect(linha.script).not.toMatch(/inspection-mode|ssl-ssh-profile|av-profile/);
    expect(emails[0].html).toContain('Profile Group');
  });

  it('grupo inexistente ou um perfil individual no lugar do grupo: 400 objeto_inexistente', async () => {
    for (const grupo of ['NAO_EXISTE', 'certificate-inspection']) {
      const r = await recusa(
        { perfis: { tipo: 'grupo', grupo } },
        { status: 400, body: { code: 'objeto_inexistente' } }
      );
      expect(r.body.campos).toEqual([{ campo: 'perfis.grupo', nomes: [grupo] }]);
    }
    await recusa({ perfis: { tipo: 'grupo' } }, { status: 400, body: { code: 'validacao' } });
  });
});

describe('createRegra: quando os perfis não podem ser usados', () => {
  it('400 perfis_deny: ação deny com perfis (antes de olhar a localidade)', async () => {
    await recusa({ action: 'deny', perfis: INDIVIDUAIS }, { status: 400, body: { code: 'perfis_deny' } });
    await recusa(
      { action: 'deny', perfis: { tipo: 'grupo', grupo: 'PG_PADRAO' } },
      { status: 400, body: { code: 'perfis_deny' } }
    );
    // Deny sem perfis continua valendo (e sem utm).
    const r = await criar({ action: 'deny', perfis: null });
    expect(r.status).toBe(200);
    expect(claro('tasks', linhaDe(r.body.taskId)).perfis).toBeNull();
  });

  it('400 perfis_indisponiveis: localidade policy-based ou ainda não importada com o TXT da T1', async () => {
    const policy = await recusa(
      { localidade: 'POLICY', perfis: INDIVIDUAIS },
      { status: 400, body: { code: 'perfis_indisponiveis', motivo: 'policy_based' } }
    );
    expect(policy.body.message).toBe(
      'Este firewall está em modo NGFW policy-based. Perfis de segurança por regra ainda não são suportados.'
    );
    const nula = await recusa(
      {
        localidade: 'NULA',
        interfaceOrigem: 'port1',
        interfaceDestino: 'any',
        objetoorigem: 'all',
        perfis: { tipo: 'individual', ssl: 'certificate-inspection', av: 'default' },
      },
      { status: 400, body: { code: 'perfis_indisponiveis', motivo: 'reimportar' } }
    );
    expect(nula.body.message).toBe('Reimporte esta localidade com os comandos novos para usar perfis de segurança.');
  });

  it('sem perfis, a regra continua podendo ser enviada em policy-based e em ngfw_modo null', async () => {
    expect((await criar({ localidade: 'POLICY' })).status).toBe(200);
    const nula = await criar({
      localidade: 'NULA',
      interfaceOrigem: 'port1',
      interfaceDestino: 'any',
      objetoorigem: 'all',
    });
    expect(nula.status).toBe(200);
    const script = claro('tasks', linhaDe(nula.body.taskId)).script;
    expect(script).not.toContain('utm-status');
  });

  it('localidade de outra Filha: 404 antes de qualquer erro de perfis (nada vaza da outra Pai)', async () => {
    for (const localidade of ['POLICY', 'NULA']) {
      const r = await chamar(tasks, {
        body: { ...REGRA, localidade, perfis: { tipo: 'individual', ssl: 'NAO', av: 'NAO' } },
        token: token.filhaB,
      });
      expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    }
    expect(emails).toHaveLength(0);
  });

  it('mensagens em inglês', async () => {
    const r = await chamar(tasks, {
      body: { ...REGRA, action: 'deny', perfis: INDIVIDUAIS },
      token: token.filhaA,
      headers: { 'x-idioma': 'en' },
    });
    expect(r.body).toMatchObject({
      code: 'perfis_deny',
      message: 'Security profiles only apply to rules with the Allow (accept) action.',
    });
  });
});
