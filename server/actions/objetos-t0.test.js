/*
 * T0, fase 3: Enviar objeto com MAC, serviço e grupo de serviços, e nome de objeto único por espaço de nomes (7b).
 * A localidade MATRIZ é importada do config-t0.txt (DNS existe como address E como service; SRV_WEB só como address).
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
import objetosApi from '../../api/objetos.js';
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

const importar = (conteudo = CONFIG_T0) =>
  chamar(localidades, { body: { type: 'import', localidade: 'MATRIZ', conteudo }, token: token.paiA });

beforeEach(async () => {
  const empresas = Object.values(EMPRESAS).map((e) => cifrarLinha('empresas', { ...e, senha: 'x', isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: proprietariosDe(empresas),
    localidades: [
      { id: 10, nome: 'MATRIZ', empresa: PAI_A, filha_uuid: FILHA_A },
      // De outro cliente (sem Filha): a Filha A não vê.
      { id: 13, nome: 'DE_OUTRO', empresa: PAI_A, filha_uuid: null },
    ],
    interfaces: [],
    objetos: [],
    tasks: [],
  });
  esquecerConferencia();
  expect((await importar()).status).toBe(200);
  emails.length = 0;
});

afterEach(() => vi.restoreAllMocks());

const criar = (body, tk = token.filhaA) =>
  chamar(tasks, { body: { type: 'createObjeto', localidade: 'MATRIZ', ...body }, token: tk });
const verificar = (espaco, nome) =>
  chamar(tasks, { body: { type: 'verificarNome', localidade: 'MATRIZ', espaco, nome }, token: token.filhaA });
const tarefa = (id) =>
  db()
    .linhas('tasks')
    .find((t) => t.id === id);
const objetoDaTarefa = (id) =>
  claro(
    'objetos',
    db()
      .linhas('objetos')
      .find((o) => o.tarefa_id === id)
  );
const nomesNoInventario = async () =>
  (await chamar(objetosApi, { body: { type: 'list', localidade: 'MATRIZ' }, token: token.filhaA })).body.map(
    (o) => o.nome
  );
const mudarStatus = async (taskId, status) => {
  await chamar(tasks, { body: { type: 'setResponsavel', taskId, responsavelId: PAI_A }, token: token.paiA });
  return chamar(tasks, { body: { type: 'updateStatus', taskId, status }, token: token.paiA });
};

const MAC = { formType: 'mac', nomeObj: 'CAMERAS', macs: 'AA-BB-CC-00-11-22, aa:bb:cc:00:11:33', desc: 'Câmeras' };
const SERVICO = {
  formType: 'servico',
  nomeObj: 'APP_NOVA',
  protocolo: 'TCP',
  portas: '8443 9000-9100',
  portaOrigem: '1024-2000',
};
const GRUPO_SERVICO = { formType: 'grupoServico', nomeObj: 'WEB_E_DNS', membros: 'HTTPS, DNS, Web Access' };

describe('createObjeto: MAC', () => {
  it('normaliza os MACs, grava type mac e membros cifrados; o objeto entra no inventário como endereço', async () => {
    const r = await criar(MAC);
    expect(r.status).toBe(200);
    const bruta = tarefa(r.body.taskId);
    expect(bruta.type).toBe('mac');
    expect(bruta.membros).toMatch(/^enc:/);
    const t = claro('tasks', bruta);
    expect(t.membros).toBe('aa:bb:cc:00:11:22, aa:bb:cc:00:11:33');
    expect(t.script).toBe(
      [
        'config firewall address',
        '    edit "CAMERAS"',
        '    set type mac',
        '    set macaddr "aa:bb:cc:00:11:22" "aa:bb:cc:00:11:33"',
        '    set comment "Câmeras | ISendIt#1"',
        'next',
        'end',
      ].join('\n')
    );
    expect(objetoDaTarefa(r.body.taskId)).toMatchObject({
      nome: 'CAMERAS',
      categoria: 'endereco',
      info: 'set macaddr "aa:bb:cc:00:11:22" "aa:bb:cc:00:11:33"',
      origem: 'tarefa',
    });
    // E-mail para a Administradora com o tipo no assunto e os MACs.
    expect(emails[0].subject).toContain('MAC Address');
    expect(emails[0].html).toContain('aa:bb:cc:00:11:22, aa:bb:cc:00:11:33');
  });

  it('MAC repetido (em outra caixa ou separador) entra uma vez', async () => {
    const r = await criar({ ...MAC, macs: 'aa:bb:cc:00:11:22, AA-BB-CC-00-11-22' });
    expect(claro('tasks', tarefa(r.body.taskId)).membros).toBe('aa:bb:cc:00:11:22');
  });

  it('ciclo com a importação: o MAC pedido e depois aplicado vira o objeto importado, sem duplicar', async () => {
    const r = await criar(MAC);
    expect(await nomesNoInventario()).toContain('CAMERAS');
    const config = `${CONFIG_T0}
config firewall address
    edit "CAMERAS"
        set type mac
        set macaddr "aa:bb:cc:00:11:22" "aa:bb:cc:00:11:33"
    next
end
`;
    expect((await importar(config)).status).toBe(200);
    const linhas = db()
      .linhas('objetos')
      .map((o) => claro('objetos', o))
      .filter((o) => o.nome === 'CAMERAS');
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ categoria: 'endereco', origem: 'import' });
    // Aplicado: o mesmo nome continua bloqueado (agora pelo firewall).
    expect((await verificar('endereco', 'cameras')).body).toEqual({ livre: false, motivo: 'firewall' });
    expect(r.status).toBe(200);
  });
});

describe('createObjeto: serviço com vários protocolos (linhas)', () => {
  const comLinhas = (linhas, extra = {}) =>
    criar({ formType: 'servico', nomeObj: 'APP_MULTI', desc: 'multi', linhas, ...extra });
  const gravada = (r) => claro('tasks', tarefa(r.body.taskId));

  it('só TCP (uma linha): gravado e script como o formato de um protocolo', async () => {
    const r = await comLinhas([{ protocolo: 'TCP', portas: '443 8443' }]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(gravada(r)).toMatchObject({ protocolo: 'TCP', porta: '443 8443' });
    expect(gravada(r).script).toBe(
      [
        'config firewall service custom',
        '    edit "APP_MULTI"',
        '    set tcp-portrange 443 8443',
        '    set comment "multi | ISendIt#1"',
        'next',
        'end',
      ].join('\n')
    );
    expect(objetoDaTarefa(r.body.taskId).info).toBe('TCP 443 8443');
  });

  it('TCP + UDP + TCP com origem: as linhas juntas por protocolo (o exemplo do ajuste)', async () => {
    const r = await comLinhas([
      { protocolo: 'TCP', portas: '2222' },
      { protocolo: 'UDP', portas: '2222' },
      { protocolo: 'TCP', portas: '8443', portaOrigem: '1024-65535' },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const t = gravada(r);
    expect(t.script).toBe(
      [
        'config firewall service custom',
        '    edit "APP_MULTI"',
        '    set tcp-portrange 2222 8443:1024-65535',
        '    set udp-portrange 2222',
        '    set comment "multi | ISendIt#1"',
        'next',
        'end',
      ].join('\n')
    );
    expect(t.script).not.toContain('set protocol');
    expect(t).toMatchObject({ protocolo: 'TCP/UDP', porta: 'TCP 2222 8443:1024-65535 · UDP 2222' });
    // protocolo e porta cifrados, como antes.
    expect(tarefa(r.body.taskId).protocolo).toMatch(/^enc:/);
    expect(tarefa(r.body.taskId).porta).toMatch(/^enc:/);
    expect(objetoDaTarefa(r.body.taskId)).toMatchObject({
      categoria: 'servico',
      info: 'TCP 2222 8443:1024-65535 · UDP 2222',
    });
    // O e-mail mostra as portas por protocolo.
    expect(emails.at(-1).html).toContain('TCP 2222 8443:1024-65535 · UDP 2222');
  });

  it('TCP + UDP + SCTP: uma linha de portrange por protocolo, na ordem TCP, UDP, SCTP', async () => {
    const r = await comLinhas([
      { protocolo: 'SCTP', portas: '2905' },
      { protocolo: 'UDP', portas: '53 5353' },
      { protocolo: 'TCP', portas: '443' },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const t = gravada(r);
    expect(t.script).toContain(
      ['    set tcp-portrange 443', '    set udp-portrange 53 5353', '    set sctp-portrange 2905'].join('\n')
    );
    expect(t.protocolo).toBe('TCP/UDP/SCTP');
  });

  it('duas linhas TCP com origens diferentes (inclusive a mesma porta de destino)', async () => {
    const r = await comLinhas([
      { protocolo: 'TCP', portas: '2222', portaOrigem: '1000' },
      { protocolo: 'TCP', portas: '2222 3000', portaOrigem: '2000-2100' },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(gravada(r).script).toContain('    set tcp-portrange 2222:1000 2222:2000-2100 3000:2000-2100');
    expect(gravada(r)).toMatchObject({ protocolo: 'TCP', porta: '2222:1000 2222:2000-2100 3000:2000-2100' });
  });

  it.each([
    ['na mesma linha', [{ protocolo: 'TCP', portas: '443 443' }]],
    [
      'em linhas diferentes do mesmo protocolo',
      [
        { protocolo: 'TCP', portas: '443' },
        { protocolo: 'TCP', portas: '8080 443' },
      ],
    ],
  ])('porta repetida no mesmo protocolo (%s): 400, nada gravado', async (_caso, linhas) => {
    const r = await comLinhas(linhas);
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(r.body.message).toBe('Porta repetida no protocolo TCP: 443.');
    expect(db().linhas('tasks')).toHaveLength(0);
  });

  it('a mesma porta em protocolos diferentes vale', async () => {
    const r = await comLinhas([
      { protocolo: 'TCP', portas: '53' },
      { protocolo: 'UDP', portas: '53' },
    ]);
    expect(r.status).toBe(200);
  });

  it('16 portas por protocolo: 16 TCP + 16 UDP valem; 17 TCP em duas linhas não', async () => {
    const portas = (inicio, n) => Array.from({ length: n }, (_, i) => inicio + i).join(' ');
    const ok = await comLinhas([
      { protocolo: 'TCP', portas: portas(100, 16) },
      { protocolo: 'UDP', portas: portas(100, 16) },
    ]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const demais = await comLinhas(
      [
        { protocolo: 'TCP', portas: portas(100, 10) },
        { protocolo: 'TCP', portas: portas(200, 7) },
      ],
      { nomeObj: 'APP_DEMAIS' }
    );
    expect(demais).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(demais.body.message).toContain('16');
    expect(demais.body.message).toContain('TCP');
  });

  it.each([
    ['linha sem porta de destino', [{ protocolo: 'TCP', portas: '' }], 'Informe ao menos uma porta de destino.'],
    ['porta inválida numa linha', [{ protocolo: 'UDP', portas: '53 70000' }], 'Porta inválida: 70000.'],
    ['origem inválida numa linha', [{ protocolo: 'TCP', portas: '443', portaOrigem: 'abc' }], 'Porta de origem'],
    ['protocolo fora de TCP/UDP/SCTP', [{ protocolo: 'ICMP', portas: '1' }], ''],
    ['quebra de linha (injeção)', [{ protocolo: 'TCP', portas: '443\n    set protocol IP' }], 'quebra de linha'],
  ])('%s: 400', async (_caso, linhas, trecho) => {
    const r = await comLinhas(linhas);
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(r.body.message).toContain(trecho);
    expect(db().linhas('tasks')).toHaveLength(0);
  });

  it('nome único continua valendo (409 com o nome de um serviço do inventário, outra caixa)', async () => {
    const r = await comLinhas([{ protocolo: 'TCP', portas: '443' }], { nomeObj: 'https' });
    expect(r).toMatchObject({ status: 409, body: { code: 'nome_duplicado' } });
  });

  it('get devolve protocolo e porta no formato novo', async () => {
    const r = await comLinhas([
      { protocolo: 'TCP', portas: '2222' },
      { protocolo: 'UDP', portas: '2222' },
    ]);
    const get = await chamar(tasks, { body: { type: 'get', taskId: r.body.taskId }, token: token.paiA });
    expect(get.body.task).toMatchObject({ protocolo: 'TCP/UDP', porta: 'TCP 2222 · UDP 2222' });
  });
});

describe('createObjeto: serviço', () => {
  it('TCP com origem: protocolo e porta cifrados, script e inventário como a importação', async () => {
    const r = await criar(SERVICO);
    expect(r.status).toBe(200);
    const bruta = tarefa(r.body.taskId);
    expect(bruta.type).toBe('servico');
    expect(bruta.protocolo).toMatch(/^enc:/);
    expect(bruta.porta).toMatch(/^enc:/);
    const t = claro('tasks', bruta);
    expect(t).toMatchObject({ protocolo: 'TCP', porta: '8443:1024-2000 9000-9100:1024-2000' });
    expect(t.script).toContain('    set tcp-portrange 8443:1024-2000 9000-9100:1024-2000');
    expect(objetoDaTarefa(r.body.taskId)).toMatchObject({
      categoria: 'servico',
      info: 'TCP 8443:1024-2000 9000-9100:1024-2000',
    });
    // O detalhe devolve o protocolo decifrado.
    const get = await chamar(tasks, { body: { type: 'get', taskId: r.body.taskId }, token: token.paiA });
    expect(get.body.task).toMatchObject({ type: 'servico', protocolo: 'TCP', porta: t.porta });
    expect(emails[0].subject).toContain('Serviço');
  });

  it.each([
    ['UDP', { protocolo: 'UDP', portas: '53,5353', portaOrigem: '' }, '53 5353', 'UDP 53 5353'],
    ['SCTP', { protocolo: 'SCTP', portas: '2905', portaOrigem: '0' }, '2905:0', 'SCTP 2905:0'],
    ['ICMP com tipo', { protocolo: 'ICMP', portas: '80', icmpTipo: 8 }, '8', 'ICMP tipo 8'],
    ['ICMP sem tipo', { protocolo: 'ICMP', icmpTipo: '' }, '', 'ICMP'],
    ['IP', { protocolo: 'IP', protocoloNumero: '47', portas: '80' }, '47', 'IP 47'],
  ])('%s', async (_caso, extra, porta, info) => {
    const r = await criar({ ...SERVICO, portaOrigem: '', ...extra });
    expect(r.status).toBe(200);
    expect(claro('tasks', tarefa(r.body.taskId)).porta ?? '').toBe(porta);
    expect(objetoDaTarefa(r.body.taskId).info).toBe(info);
  });

  it('cancelar o chamado tira o serviço do inventário (autocompletar)', async () => {
    const r = await criar(SERVICO);
    expect(await nomesNoInventario()).toContain('APP_NOVA');
    expect((await mudarStatus(r.body.taskId, 'cancelado')).status).toBe(200);
    expect(await nomesNoInventario()).not.toContain('APP_NOVA');
  });

  it('o serviço pedido já vale numa regra (chamado ainda aberto)', async () => {
    expect((await criar(SERVICO)).status).toBe(200);
    const regra = await chamar(tasks, {
      body: {
        type: 'createRegra',
        nomeRegra: 'USA-APP-NOVA',
        interfaceOrigem: 'ZONA_LAN',
        interfaceDestino: 'SDWAN-INET',
        objetoorigem: 'REDE_LAN',
        objetodestino: 'all',
        porta: 'APP_NOVA',
        action: 'accept',
        localidade: 'MATRIZ',
      },
      token: token.filhaA,
    });
    expect(regra.status).toBe(200);
  });
});

describe('createObjeto: grupos', () => {
  it('grupo de serviços com serviços e grupos do inventário', async () => {
    const r = await criar(GRUPO_SERVICO);
    expect(r.status).toBe(200);
    expect(tarefa(r.body.taskId).type).toBe('grupoServico');
    expect(claro('tasks', tarefa(r.body.taskId)).script).toContain('    set member "HTTPS" "DNS" "Web Access"');
    expect(objetoDaTarefa(r.body.taskId)).toMatchObject({
      categoria: 'grupo_servico',
      info: 'set member HTTPS, DNS, Web Access',
    });
  });

  it.each([
    ['grupo de serviços com membro inexistente', { ...GRUPO_SERVICO, membros: 'HTTPS, FTP' }, ['FTP']],
    ['grupo de serviços com um endereço', { ...GRUPO_SERVICO, membros: 'HTTPS, SRV_WEB' }, ['SRV_WEB']],
    ['grupo de serviços com caixa diferente (exato)', { ...GRUPO_SERVICO, membros: 'https' }, ['https']],
    [
      'grupo de endereços com membro inexistente',
      { formType: 'addressGroup', nomeObj: 'GRP_X', membros: 'SRV_WEB, NAO_EXISTE' },
      ['NAO_EXISTE'],
    ],
    ['grupo de endereços com um serviço', { formType: 'addressGroup', nomeObj: 'GRP_X', membros: 'HTTPS' }, ['HTTPS']],
  ])('400 objeto_inexistente: %s (nada gravado, sem e-mail)', async (_caso, body, nomes) => {
    const antes = db().linhas('tasks').length;
    const r = await criar(body);
    expect(r).toMatchObject({
      status: 400,
      body: { code: 'objeto_inexistente', campos: [{ campo: 'membros', nomes }] },
    });
    expect(db().linhas('tasks')).toHaveLength(antes);
    expect(emails).toHaveLength(0);
  });

  it('um grupo não pode conter a si mesmo (400)', async () => {
    const r = await criar({ ...GRUPO_SERVICO, nomeObj: 'NOVO_GRUPO', membros: 'HTTPS, novo_grupo' });
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(r.body.message).toBe('Um grupo não pode conter a si mesmo.');
  });
});

describe('nome de objeto único por espaço (7b)', () => {
  it.each([
    [
      'endereço com o nome de um endereço importado, outra caixa',
      { formType: 'fqdn', nomeObj: 'srv_web', fqdn: 'a.com' },
    ],
    ['MAC com o nome de um FQDN importado', { ...MAC, nomeObj: 'Site_Exemplo' }],
    ['grupo de endereços com o nome de um endereço', { formType: 'addressGroup', nomeObj: 'REDE_lan', membros: 'all' }],
    ['serviço com o nome de um grupo de serviços', { ...SERVICO, nomeObj: 'web access' }],
    ['grupo de serviços com o nome de um serviço', { ...GRUPO_SERVICO, nomeObj: 'App_8443' }],
  ])('409 nome_duplicado (firewall): %s', async (_caso, body) => {
    const r = await criar(body);
    expect(r).toMatchObject({ status: 409, body: { code: 'nome_duplicado', motivo: 'firewall' } });
    expect(r.body.message).toBe('Já existe um objeto com este nome neste firewall.');
    expect(emails).toHaveLength(0);
  });

  it('o mesmo nome no outro espaço é aceito (serviço SRV_WEB com o endereço SRV_WEB; endereço PING com o serviço)', async () => {
    expect((await criar({ ...SERVICO, nomeObj: 'SRV_WEB' })).status).toBe(200);
    expect((await criar({ formType: 'fqdn', nomeObj: 'ping', fqdn: 'a.com' })).status).toBe(200);
  });

  it('contra um chamado aberto: 409 (chamado); cancelado libera o nome', async () => {
    const r = await criar(SERVICO);
    const repetido = await criar({ ...GRUPO_SERVICO, nomeObj: 'app_nova' });
    expect(repetido).toMatchObject({ status: 409, body: { code: 'nome_duplicado', motivo: 'chamado' } });
    expect((await verificar('servico', 'APP_NOVA')).body).toEqual({ livre: false, motivo: 'chamado' });
    // Outro espaço: livre.
    expect((await verificar('endereco', 'APP_NOVA')).body).toEqual({ livre: true });

    expect((await mudarStatus(r.body.taskId, 'cancelado')).status).toBe(200);
    expect((await verificar('servico', 'app_nova')).body).toEqual({ livre: true });
    expect((await criar({ ...SERVICO, nomeObj: 'App_Nova' })).status).toBe(200);
  });

  it('chamado aberto cujo objeto não está no inventário continua bloqueando', async () => {
    const r = await criar(MAC);
    const banco = db();
    banco.tabelas.objetos = banco.tabelas.objetos.filter((o) => o.tarefa_id !== r.body.taskId);
    expect(await criar({ ...MAC, nomeObj: 'cameras' })).toMatchObject({
      status: 409,
      body: { code: 'nome_duplicado', motivo: 'chamado' },
    });
  });

  it('verificarNome nunca devolve nomes; localidade de outro cliente = 404 (e createObjeto também, antes do 409)', async () => {
    const r = await verificar('servico', 'dns');
    expect(r.body).toEqual({ livre: false, motivo: 'firewall' });
    const outra = await chamar(tasks, {
      body: { type: 'verificarNome', localidade: 'DE_OUTRO', espaco: 'endereco', nome: 'X' },
      token: token.filhaA,
    });
    expect(outra).toMatchObject({ status: 404, body: { code: 'nao_encontrada' } });
    expect(await criar({ ...SERVICO, nomeObj: 'DNS', localidade: 'DE_OUTRO' })).toMatchObject({ status: 404 });
  });
});

describe('createObjeto: validação (400, nada gravado)', () => {
  it.each([
    ['MAC inválido', { ...MAC, macs: 'aa:bb:cc:dd:ee' }, 'Endereço MAC inválido: aa:bb:cc:dd:ee.'],
    ['MAC com separadores misturados', { ...MAC, macs: 'aa:bb-cc:dd:ee:ff' }, 'Endereço MAC inválido'],
    ['sem MAC', { ...MAC, macs: ' , ' }, 'Informe ao menos um endereço MAC.'],
    [
      'mais de 50 MACs',
      {
        ...MAC,
        macs: Array.from({ length: 51 }, (_, i) => `aa:bb:cc:dd:ee:${i.toString(16).padStart(2, '0')}`).join(','),
      },
      'no máximo 50',
    ],
    ['serviço sem protocolo', { ...SERVICO, protocolo: undefined }, 'Escolha o protocolo'],
    ['protocolo desconhecido', { ...SERVICO, protocolo: 'GRE' }, 'Escolha o protocolo'],
    ['porta 0 no destino', { ...SERVICO, portas: '0' }, 'Porta inválida: 0.'],
    ['porta 65536', { ...SERVICO, portas: '443 65536' }, 'Porta inválida: 65536.'],
    ['faixa invertida', { ...SERVICO, portas: '2000-1000' }, 'Porta inválida: 2000-1000.'],
    ['porta com texto', { ...SERVICO, portas: '443 http' }, 'Porta inválida: http.'],
    ['sem porta de destino', { ...SERVICO, portas: '' }, 'Informe ao menos uma porta de destino.'],
    ['mais de 16 faixas', { ...SERVICO, portas: Array.from({ length: 17 }, (_, i) => 100 + i).join(' ') }, '16'],
    ['porta de origem inválida', { ...SERVICO, portaOrigem: '70000' }, 'Porta de origem inválida'],
    ['IP sem número', { ...SERVICO, protocolo: 'IP', protocoloNumero: '' }, 'número do protocolo IP'],
    ['IP com número 256', { ...SERVICO, protocolo: 'IP', protocoloNumero: '256' }, 'número do protocolo IP'],
    ['ICMP com tipo 300', { ...SERVICO, protocolo: 'ICMP', icmpTipo: '300' }, 'O tipo ICMP'],
    ['grupo de serviços sem membros', { ...GRUPO_SERVICO, membros: '' }, 'Escolha ao menos um membro.'],
  ])('%s', async (_caso, body, mensagem) => {
    const r = await criar(body);
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(r.body.message).toContain(mensagem);
    expect(db().linhas('tasks')).toHaveLength(0);
  });

  it.each([
    ['nomeObj', MAC],
    ['macs', MAC],
    ['desc', MAC],
    ['portas', SERVICO],
    ['portaOrigem', SERVICO],
    ['membros', GRUPO_SERVICO],
    ['nomeObj', SERVICO],
    ['icmpTipo', { ...SERVICO, protocolo: 'ICMP' }],
    ['protocoloNumero', { ...SERVICO, protocolo: 'IP' }],
  ])('quebra de linha em %s = 400 (S8)', async (campo, base) => {
    // Quebra no meio (nas pontas o trim já tira).
    const valor = { macs: 'aa:bb:cc:dd:ee:ff\nset', icmpTipo: '8\n9', protocoloNumero: '47\nset' }[campo] ?? 'X\nset Y';
    const r = await criar({ ...base, [campo]: valor });
    expect(r).toMatchObject({ status: 400, body: { code: 'validacao' } });
    expect(db().linhas('tasks')).toHaveLength(0);
  });

  it('mensagens em inglês com X-Idioma: en', async () => {
    const r = await chamar(tasks, {
      body: { type: 'createObjeto', localidade: 'MATRIZ', ...SERVICO, portas: '0' },
      token: token.filhaA,
      headers: { 'x-idioma': 'en' },
    });
    expect(r.body.message).toBe('Invalid port: 0. Use a port from 1 to 65535 or a range like 1000-2000.');
    const dup = await chamar(tasks, {
      body: { type: 'createObjeto', localidade: 'MATRIZ', ...SERVICO, nomeObj: 'dns' },
      token: token.filhaA,
      headers: { 'x-idioma': 'en' },
    });
    expect(dup.body.message).toBe('An object with this name already exists on this firewall.');
  });
});
