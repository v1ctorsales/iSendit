/*
 * T0, fase 1 (migration 016): importação do FortiGate com categorias, zonas com membros (cifrados), SD-WAN, serviços,
 * usuários (sem credenciais) e nomes de regras (cifrados); interfaces.list, objetos.list (com o filtro de categorias) e
 * localidades.inventarioStatus. Supabase falso em memória (importar_config_t0 e, desde a T1, importar_config_t1 reescritas em JS).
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

import { cifrarLinha, indiceObjetoNoEspaco } from '../campos-cifrados.js';
import { criptoPadrao, esquecerConferencia, ehCifrado, indiceObjeto } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { claro, linhasCriptoChaves, textoPuroNoBanco } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe } from '../test/usuarios.js';
import interfaces from '../../api/interfaces.js';
import localidades from '../../api/localidades.js';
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

const CONFIG_T0 = fs.readFileSync(path.join(__dirname, '..', 'fortios', '__fixtures__', 'config-t0.txt'), 'utf8');

/** Valores do arquivo que nunca podem aparecer no banco nem na resposta (credenciais e dados pessoais). */
const PROIBIDOS = [
  'passwd',
  'ENC ',
  'SH2c3VwZXJzZWNyZXRhLXNlbmhhLWRvLWpvYW8=',
  'FTKMOB0000000001',
  'joao@example.com',
  '+5511999990000',
  'LDAP_CORP',
];

beforeEach(() => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      { id: 11, nome: 'MATRIZ', empresa: PAI_B, filha_uuid: FILHA_B },
      { id: 12, nome: 'SO_DA_A', empresa: PAI_A, filha_uuid: FILHA_A },
    ],
    interfaces: [
      { id: 20, nome: 'port1', localidade: 'MATRIZ', empresa: PAI_A },
      { id: 21, nome: 'port9', localidade: 'MATRIZ', empresa: PAI_B },
    ],
    objetos: [],
    tasks: [],
  });
  esquecerConferencia();
});

afterEach(() => vi.restoreAllMocks());

const importar = (conteudo, tk = token.paiA, localidade = 'MATRIZ') =>
  chamar(localidades, { body: { type: 'import', localidade, conteudo }, token: tk });
const listarInterfaces = (tk = token.paiA, localidade = 'MATRIZ') =>
  chamar(interfaces, { body: { type: 'list', localidade }, token: tk });
const listarObjetos = (tk = token.paiA, extra = {}) =>
  chamar(objetos, { body: { type: 'list', localidade: 'MATRIZ', ...extra }, token: tk });
const status = (tk = token.paiA, localidade = 'MATRIZ') =>
  chamar(localidades, { body: { type: 'inventarioStatus', localidade }, token: tk });
const daA = (tabela) =>
  db()
    .linhas(tabela)
    .filter((l) => l.empresa === PAI_A && (tabela === 'localidades' ? l.nome === 'MATRIZ' : l.localidade === 'MATRIZ'));

describe('importação T0 (016)', () => {
  it('grava categorias, tipos e membros cifrados; responde só com números', async () => {
    const r = await importar(CONFIG_T0);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      success: true,
      contagem: {
        // 024: o ssl.root (set type tunnel) conta como túnel.
        interfaces: 1,
        tuneis: 1,
        nomesVpn: 0,
        zonas: 1,
        sdwan: 2,
        enderecos: 7,
        gruposEndereco: 1,
        servicos: 6,
        gruposServico: 1,
        usuarios: 2,
        gruposUsuario: 2,
        regras: 3,
        // T1: o config-t0.txt não tem perfis nem system settings.
        gruposPerfis: 0,
        perfisSsl: 0,
        perfisAv: 0,
        perfisWeb: 0,
        perfisDns: 0,
        perfisApp: 0,
        perfisIps: 0,
        // 023: nem as seções de NAT (centralNat null = comandos antigos).
        vips: 0,
        gruposVip: 0,
        ippools: 0,
      },
      ngfwModo: 'profile-based',
      settingsPresente: false,
      centralNat: null,
      objetosDeTarefaMantidos: 0,
    });
    expect(r.body.importadoEm).toEqual(expect.any(String));
    expect(Object.keys(r.body).sort()).toEqual(
      [
        'centralNat',
        'contagem',
        'importadoEm',
        'message',
        'ngfwModo',
        'objetosDeTarefaMantidos',
        'settingsPresente',
        'success',
      ].sort()
    );
    // Nenhum nome (de usuário, inclusive) na resposta.
    expect(JSON.stringify(r.body)).not.toMatch(/joao|maria|VPN_USERS|LAN_PARA_INTERNET/);

    // Interfaces: nome legível, tipo, membros cifrados (JSON de array) só em zonas.
    const ifs = daA('interfaces');
    expect(ifs.map((i) => [i.nome, i.tipo])).toEqual([
      ['ZONA_LAN', 'zona'],
      ['virtual-wan-link', 'sdwan'],
      ['SDWAN-INET', 'sdwan'],
      ['port5 (alias: DMZ)', 'interface'],
      ['ssl.root (alias: SSL VPN interface)', 'vpn'],
    ]);
    for (const i of ifs) {
      if (['interface', 'vpn'].includes(i.tipo)) expect(i.membros).toBeNull();
      else expect(ehCifrado(i.membros)).toBe(true);
    }
    expect(JSON.parse(claro('interfaces', ifs[0]).membros)).toEqual(['port3', 'port4']);
    expect(JSON.parse(claro('interfaces', ifs[1]).membros)).toEqual(['port1']);
    // A interface antiga (port1) saiu: agora é membro do SD-WAN.
    expect(ifs.find((i) => i.nome === 'port1')).toBeUndefined();

    // Objetos: categoria legível, nome e info cifrados, hash por espaço.
    const objs = daA('objetos').map((o) => ({ ...o, claro: claro('objetos', o) }));
    const porCategoria = (c) => objs.filter((o) => o.categoria === c).map((o) => o.claro.nome);
    expect(porCategoria('servico')).toEqual(['ALL', 'HTTPS', 'DNS', 'PING', 'GRE', 'APP_8443']);
    expect(porCategoria('grupo_servico')).toEqual(['Web Access']);
    expect(porCategoria('usuario')).toEqual(['joao.silva', 'maria.ldap']);
    expect(porCategoria('grupo_usuario')).toEqual(['VPN_USERS', 'FSSO_GRUPO']);
    expect(porCategoria('endereco')).toContain('IMPRESSORAS');
    for (const o of objs) {
      expect(o.nome_hash).toBe(indiceObjetoNoEspaco(criptoPadrao, PAI_A, o.categoria, o.claro.nome));
      expect(o.tipo).toBe(['endereco', 'grupo_endereco'].includes(o.categoria) ? 'origem/destino' : null);
    }
    // address DNS e service DNS: os dois, com hashes diferentes.
    const dns = objs.filter((o) => o.claro.nome === 'DNS');
    expect(dns.map((o) => o.categoria).sort()).toEqual(['endereco', 'servico']);
    expect(dns[0].nome_hash).not.toBe(dns[1].nome_hash);
    expect(dns.find((o) => o.categoria === 'endereco').nome_hash).toBe(indiceObjeto(PAI_A, 'DNS'));

    // Nomes de regras e data na localidade.
    const loc = daA('localidades')[0];
    expect(ehCifrado(loc.regras_nomes)).toBe(true);
    expect(JSON.parse(claro('localidades', loc).regras_nomes)).toEqual([
      'LAN_PARA_INTERNET',
      'DMZ_WEB',
      'Regra "com aspas"',
    ]);
    expect(loc.importado_em).toBe(r.body.importadoEm);
  });

  it('nenhum valor sensível em texto puro no banco e nenhuma credencial em lugar nenhum', async () => {
    const erros = vi.spyOn(console, 'error');
    const avisos = vi.spyOn(console, 'warn');
    expect((await importar(CONFIG_T0)).status).toBe(200);
    expect(textoPuroNoBanco(db())).toEqual([]);
    const tudo = JSON.stringify(db().tabelas);
    for (const p of PROIBIDOS) expect(tudo).not.toContain(p);
    // Nomes de usuário só cifrados.
    expect(tudo).not.toContain('joao.silva');
    // Mesmo decifrando tudo, nada de credencial.
    const decifrado = JSON.stringify([
      ...daA('objetos').map((o) => claro('objetos', o)),
      ...daA('interfaces').map((i) => claro('interfaces', i)),
      ...daA('localidades').map((l) => claro('localidades', l)),
    ]);
    for (const p of PROIBIDOS) expect(decifrado).not.toContain(p);
    expect(decifrado).toContain('joao.silva');
    // Nada do arquivo vai para log.
    expect([...erros.mock.calls, ...avisos.mock.calls]).toEqual([]);
  });

  it('mantém os objetos de tarefa ainda não concluída; o do config com o mesmo nome vence sem duplicar', async () => {
    db().tabelas.tasks.push(
      { id: 70, status: 'aguardando_cliente', localidade: 'MATRIZ', empresa_destino_uuid: PAI_A },
      { id: 71, status: 'aberto', localidade: 'MATRIZ', empresa_destino_uuid: PAI_A },
      { id: 72, status: 'concluido', localidade: 'MATRIZ', empresa_destino_uuid: PAI_A }
    );
    const deTarefa = (id, nome, tarefa) =>
      cifrarLinha('objetos', {
        id,
        nome,
        info: 'set fqdn "x.com"',
        tipo: 'origem/destino',
        localidade: 'MATRIZ',
        empresa: PAI_A,
        origem: 'tarefa',
        tarefa_id: tarefa,
      });
    db().tabelas.objetos.push(
      deTarefa(80, 'FICA', 70),
      deTarefa(81, 'SRV_WEB', 71), // o config tem um address SRV_WEB: vence
      deTarefa(82, 'SAI', 72)
    );
    const r = await importar(CONFIG_T0);
    expect(r.body.objetosDeTarefaMantidos).toBe(1);
    const nomes = daA('objetos').map((o) => claro('objetos', o).nome);
    expect(nomes).toContain('FICA');
    expect(nomes).not.toContain('SAI');
    expect(nomes.filter((n) => n === 'SRV_WEB')).toHaveLength(1);
    expect(daA('objetos').find((o) => o.id === 81)).toMatchObject({ origem: 'import', tarefa_id: null });
  });

  it('importar de novo não duplica nada', async () => {
    await importar(CONFIG_T0);
    const antes = { ifs: daA('interfaces').length, objs: daA('objetos').length };
    const r = await importar(CONFIG_T0);
    expect(r.status).toBe(200);
    expect({ ifs: daA('interfaces').length, objs: daA('objetos').length }).toEqual(antes);
  });

  it('arquivo sem nada reconhecível: 400 vazio e nada muda', async () => {
    const r = await importar('FW01 # show nada\nqualquer coisa');
    expect(r).toMatchObject({ status: 400, body: { code: 'vazio' } });
    expect(daA('interfaces').map((i) => i.nome)).toEqual(['port1']);
    expect(daA('localidades')[0].importado_em).toBeUndefined();
  });

  it('só nomes de regras também importa (e grava a data)', async () => {
    const r = await importar('FW01 # show firewall policy | grep "set name"\n    set name "R1"\n');
    expect(r.status).toBe(200);
    expect(r.body.contagem.regras).toBe(1);
    expect(JSON.parse(claro('localidades', daA('localidades')[0]).regras_nomes)).toEqual(['R1']);
  });

  it('sem nomes de regras no arquivo: regras_nomes fica null', async () => {
    await importar(CONFIG_T0);
    await importar('config system interface\n edit "port1"\n next\nend');
    expect(daA('localidades')[0].regras_nomes).toBeNull();
  });

  it('Filha não importa (403); localidade de outra empresa (ou inexistente) = 404 sem mexer em nada', async () => {
    expect((await importar(CONFIG_T0, token.filhaA)).status).toBe(403);
    const r = await importar(CONFIG_T0, token.paiB, 'SO_DA_A');
    expect(r).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    expect(
      db()
        .linhas('localidades')
        .find((l) => l.id === 12).importado_em
    ).toBeUndefined();
    // PAI_B importa a MATRIZ dela: a da A fica como estava.
    expect((await importar(CONFIG_T0, token.paiB)).status).toBe(200);
    expect(daA('interfaces').map((i) => i.nome)).toEqual(['port1']);
    expect(daA('localidades')[0].importado_em).toBeUndefined();
  });
});

describe('interfaces.list e objetos.list (016)', () => {
  it('interfaces: tipo e membros decifrados, para a Pai e para a Filha da localidade', async () => {
    await importar(CONFIG_T0);
    for (const tk of [token.paiA, token.filhaA]) {
      const r = await listarInterfaces(tk);
      expect(r.status).toBe(200);
      expect(r.body).toEqual([
        { nome: 'ZONA_LAN', tipo: 'zona', membros: ['port3', 'port4'] },
        {
          nome: 'virtual-wan-link',
          tipo: 'sdwan',
          membros: ['port1'],
          detalhes: { port1: { alias: 'INTERNET_A', ip: '203.0.113.10', tunel: false } },
        },
        {
          nome: 'SDWAN-INET',
          tipo: 'sdwan',
          membros: ['port2'],
          detalhes: { port2: { alias: null, ip: null, tunel: false } },
        },
        { nome: 'port5 (alias: DMZ)', tipo: 'interface', membros: [] },
        { nome: 'ssl.root (alias: SSL VPN interface)', tipo: 'vpn', membros: [] },
      ]);
    }
    expect((await listarInterfaces(token.filhaB)).body).toEqual([{ nome: 'port9', tipo: 'interface', membros: [] }]);
  });

  it('interface cadastrada à mão: tipo interface, sem membros; linhas antigas sem tipo também', async () => {
    const r = await chamar(interfaces, {
      body: { type: 'create', localidade: 'MATRIZ', nome: 'wan3' },
      token: token.paiA,
    });
    expect(r.status).toBe(200);
    expect((await listarInterfaces()).body).toEqual([
      { nome: 'port1', tipo: 'interface', membros: [] },
      { nome: 'wan3', tipo: 'interface', membros: [] },
    ]);
  });

  it('objetos: categoria em cada item e o filtro opcional de categorias', async () => {
    await importar(CONFIG_T0);
    const todos = await listarObjetos();
    expect(todos.status).toBe(200);
    expect(todos.body.find((o) => o.nome === 'PING')).toEqual({
      nome: 'PING',
      info: 'ICMP tipo 8',
      categoria: 'servico',
    });
    expect(new Set(todos.body.map((o) => o.categoria))).toEqual(
      new Set(['endereco', 'grupo_endereco', 'servico', 'grupo_servico', 'usuario', 'grupo_usuario'])
    );
    const servicos = await listarObjetos(token.filhaA, { categorias: ['servico', 'grupo_servico'] });
    expect(servicos.body.map((o) => o.nome)).toEqual(['ALL', 'HTTPS', 'DNS', 'PING', 'GRE', 'APP_8443', 'Web Access']);
    expect((await listarObjetos(token.paiA, { categorias: ['senha'] })).status).toBe(400);
    expect((await listarObjetos(token.paiA, { categorias: [] })).status).toBe(400);
  });

  it('usuário local: o tipo sai como "type: password" (é o tipo de autenticação, não a senha); grupo sem membros, null', async () => {
    await importar(CONFIG_T0);
    const usuarios = await listarObjetos(token.filhaA, { categorias: ['usuario', 'grupo_usuario'] });
    expect(usuarios.body).toEqual([
      { nome: 'joao.silva', info: 'type: password', categoria: 'usuario' },
      { nome: 'maria.ldap', info: 'type: ldap', categoria: 'usuario' },
      { nome: 'VPN_USERS', info: 'set member joao.silva, maria.ldap', categoria: 'grupo_usuario' },
      { nome: 'FSSO_GRUPO', info: null, categoria: 'grupo_usuario' },
    ]);
  });
});

describe('localidades.inventarioStatus (016)', () => {
  it('antes e depois da importação, para a Pai e para a Filha da localidade', async () => {
    expect((await status()).body).toEqual({
      importadoEm: null,
      temServicos: false,
      temRegrasNomes: false,
      ngfwModo: null,
      temPerfis: false,
      centralNat: null,
      vpnImportada: false,
    });
    await importar(CONFIG_T0);
    for (const tk of [token.paiA, token.filhaA]) {
      const r = await status(tk);
      expect(r.status).toBe(200);
      // T1: sem system settings no arquivo, o padrão (profile-based); sem perfis.
      expect(r.body).toEqual({
        importadoEm: expect.any(String),
        temServicos: true,
        temRegrasNomes: true,
        ngfwModo: 'profile-based',
        temPerfis: false,
        centralNat: null,
        vpnImportada: true,
      });
    }
    // Arquivo antigo (sem serviços nem nomes de regras): o aviso da fase 2.
    await importar('config firewall address\n edit "A"\n  set subnet 10.0.0.1 255.255.255.255\n next\nend');
    expect((await status()).body).toMatchObject({ temServicos: false, temRegrasNomes: false });
  });

  it('localidade de outra Filha, de outra Pai ou inexistente: 404', async () => {
    expect((await status(token.filhaB, 'SO_DA_A')).status).toBe(404);
    expect((await status(token.paiB, 'SO_DA_A')).status).toBe(404);
    expect((await status(token.paiA, 'NAO_EXISTE')).status).toBe(404);
  });
});

describe('indiceObjetoNoEspaco', () => {
  it('endereço = o índice de sempre; outros espaços com prefixo; grupo no mesmo espaço do membro', () => {
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'endereco', 'X')).toBe(indiceObjeto(PAI_A, 'X'));
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, undefined, 'X')).toBe(indiceObjeto(PAI_A, 'X'));
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'grupo_endereco', 'X')).toBe(indiceObjeto(PAI_A, 'X'));
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'servico', 'X')).toBe(indiceObjeto(PAI_A, 'servico:X'));
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'grupo_servico', 'X')).toBe(indiceObjeto(PAI_A, 'servico:X'));
    expect(indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'usuario', 'X')).not.toBe(
      indiceObjetoNoEspaco(criptoPadrao, PAI_A, 'grupo_usuario', 'X')
    );
  });
});
