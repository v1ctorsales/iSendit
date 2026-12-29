/*
 * Marcador copiado errado e termo que ficou de fora, no motor inteiro. Provedor falso: nenhuma chamada externa.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { ia } = vi.hoisted(() => ({ ia: { recebidos: [], respostas: [] } }));
vi.mock('./provedor.js', () => ({
  provedorAtivo: () => null,
  interpretar: async (pedido) => {
    ia.recebidos.push(JSON.parse(pedido.mensagem));
    const bloco = pedido.nomeEsquema.replace('pedido_de_', '');
    return { dados: { ...vazia(bloco), ...ia.respostas.shift() }, tokensEntrada: 1, tokensSaida: 1 };
  },
}));

import {
  CASOS,
  conferirCaso,
  CONTEXTO,
  EMPRESAS,
  frasesDe,
  INVENTARIO,
  montarObtido,
} from '../../scripts/avaliar-ia-casos.mjs';
import { ESQUEMAS } from './interpretar.js';
import { corrigirMarcadores, prepararNomes, semSegredos } from './mascarar.js';
import { CONTEUDO_NOVO, processar } from './motor.js';
import { acharNaoUsados } from './nao-usados.js';

const VAZIOS = { string: '', array: [], boolean: false, enum: '' };
const vazia = (bloco) => ({
  ...Object.fromEntries(Object.entries(ESQUEMAS[bloco].shape).map(([campo, z]) => [campo, VAZIOS[z.def.type]])),
  tipo: bloco,
  assunto_fora: 'nenhum',
});
const nomes = prepararNomes({ inventario: INVENTARIO, empresas: EMPRESAS });

/** Uma conversa: `[mensagem ou entrada, resposta da IA]`. Devolve o último `processar`. */
async function conversar(...turnos) {
  let r = { conteudo: CONTEUDO_NOVO };
  for (const [dito, ...respostas] of turnos) {
    ia.respostas = respostas;
    r = await processar({
      entrada: typeof dito === 'string' ? { mensagem: semSegredos(dito, nomes), formularioIntocado: false } : dito,
      conteudo: r.conteudo,
      nomes,
      contexto: CONTEXTO,
      idioma: 'pt-BR',
      segundaChamada: async () => true,
    });
  }
  return r;
}
const naoUsados = async (...turnos) => (await conversar(...turnos)).resposta.naoUsados;
const https = [{ nome: 'HTTPS', protocolo: '', porta: '' }];

beforeEach(() => {
  ia.recebidos = [];
});

describe('casos da avaliação', () => {
  const caso = (trecho) => CASOS.regra.find((c) => frasesDe(c)[0].includes(trecho));

  it('marcador copiado errado: corrigido, e o caso fica certo', async () => {
    const [frase, esperado] = caso('bloqueia o acesso das CAMERAS');
    const r = await conversar([
      frase,
      { origem: ['NOMA_1'], destino: ['internet'], acao: 'negar', pergunta: 'É o NOMA_1 ou o NOMA_7?' },
    ]);
    expect(conferirCaso(montarObtido(r), esperado)).toMatchObject({ erros: [], graves: [] });
    expect(r.resposta).toMatchObject({ naoUsados: [], pergunta: 'É o CAMERAS ou o ?' });
    expect(JSON.stringify([r.resposta, r.conteudo.interpretacao])).not.toMatch(/NOM[AE]_/);
  });

  it('grupo que a IA deixou de fora: volta em naoUsados, sem preencher, e deixa de ser grave', async () => {
    const [frase, esperado] = caso('ESTAGIO');
    const r = await conversar([frase, { destino: ['NOME_2'], finalidade: 'acesso do NOME_1' }]);
    expect(r.resposta.naoUsados).toEqual([{ termo: 'ESTAGIO', tipo: 'grupo_usuario' }]);
    expect(r.resposta.mudancas.some((m) => m.campo === 'grupos')).toBe(false);
    const obtido = montarObtido(r);
    expect(conferirCaso(obtido, esperado)).toMatchObject({ graves: [], erros: [expect.stringMatching('grupos_')] });
    expect(conferirCaso({ ...obtido, naoUsados: [] }, esperado).graves).toEqual(['ESTAGIO sumiu sem aviso']);
    // No campo errado, não sumiu.
    expect(conferirCaso({ ...obtido, naoUsados: [], origem: ['ESTAGIO'] }, esperado).graves).toEqual([]);
  });
});

describe('naoUsados na conversa', () => {
  it('correção em duas mensagens: o termo trocado não entra; só vale a mensagem nova', async () => {
    const um = [
      'libera https da REDE-FILIAL pro SRV-FISCAL',
      { origem: ['NOME_1'], destino: ['NOME_2'], servicos: https },
    ];
    const dois = { origem: ['NOME_1'], destino: ['NOME_3'], servicos: https };
    const r = await conversar(um, ['opa, não é o SRV-FISCAL, é o SRV-BI', dois]);
    expect(r.resposta).toMatchObject({ naoUsados: [], removidos: [{ campo: 'destino', termo: 'SRV-FISCAL' }] });
    // Trocado sem dizer "não é".
    expect(await naoUsados(um, ['o destino era SRV-FISCAL, agora SRV-BI', dois])).toEqual([]);
    // O que ficou de fora na primeira não se repete na segunda; o novo que a IA perdeu, sim.
    const semOrigem = [um[0], { destino: ['NOME_2'] }];
    expect(await naoUsados(semOrigem, ['em https', { destino: ['NOME_2'], servicos: https }])).toEqual([]);
    expect(await naoUsados(um, ['e o SRV-BI também', um[1]])).toEqual([{ termo: 'SRV-BI', tipo: 'endereco' }]);
  });

  it('objeto e VPN: IP, MAC, domínio e nome', async () => {
    const objeto = await conversar([
      'cria um grupo com o SRV-BI, 10.0.0.9, 00:11:22:33:44:55 e app.exemplo.com',
      { classe: 'addressGroup', membros: ['NOMA_1'] },
    ]);
    expect(objeto.resposta.mudancas).toContainEqual(expect.objectContaining({ campo: 'membros', nomes: ['SRV-BI'] }));
    expect(objeto.resposta.naoUsados).toEqual([
      { termo: '10.0.0.9', tipo: 'ip' },
      { termo: '00:11:22:33:44:55', tipo: 'mac' },
      { termo: 'app.exemplo.com', tipo: 'dominio' },
    ]);
    const vpn = await conversar([
      'fecha uma vpn ipsec, peer 198.51.100.7, daqui a REDE-FILIAL e de lá 172.20.0.0/24',
      { peer: 'IPS_1', redes_locais: ['NOME_1'] },
    ]);
    expect(vpn.resposta.mudancas).toContainEqual(expect.objectContaining({ campo: 'peer', valor: '198.51.100.7' }));
    expect(vpn.resposta.naoUsados).toEqual([{ termo: '172.20.0.0/24', tipo: 'ip' }]);
  });

  it('segredo, empresa e e-mail solto não entram', async () => {
    const frase = 'aqui da Padaria Exemplo (a@b.com), libera o SRV-BI, a senha é Abc123';
    expect(await naoUsados([frase, {}])).toEqual([{ termo: 'SRV-BI', tipo: 'endereco' }]);
  });

  it('só com o pedido interpretado: fora, dúvida, indefinido e tipo sugerido = []', async () => {
    for (const tipo of ['fora', 'duvida', 'indefinido']) {
      expect(await naoUsados(['e o SRV-BI?', { tipo }])).toEqual([]);
    }
    const regra = ['libera pro SRV-FISCAL', { destino: ['NOME_1'] }];
    expect(await naoUsados(regra, ['quero uma vpn com a REDE-FILIAL', { tipo: 'vpn' }])).toEqual([]);
  });

  it('segunda chamada: vale a leitura com o bloco certo', async () => {
    const turno = ['o SRV-BI e a REDE-FILIAL', { tipo: 'vpn' }, { redes_locais: ['NOME_2'] }];
    expect(await naoUsados(turno)).toEqual([{ termo: 'SRV-BI', tipo: 'endereco' }]);
    expect(ia.recebidos).toHaveLength(2);
  });

  it('interpretarComo painel: o que já está na regra não ficou de fora', async () => {
    const regra = ['libera do SRV-BI pro 10.0.0.9 e pro 10.0.0.8', { origem: ['NOME_1'], destino: ['IP_1'] }];
    const painel = [{ interpretarComo: { tipo: 'objeto', modo: 'painel' } }, { classe: 'ip' }];
    expect(await naoUsados(regra, painel)).toEqual([{ termo: '10.0.0.8', tipo: 'ip' }]);
  });
});

describe('desistência na mesma mensagem', () => {
  const mapa = Object.fromEntries(['A', 'B', 'C'].map((valor, i) => [`NOME_${i + 1}`, { valor, tipos: ['endereço'] }]));
  const sobram = (mensagem) => acharNaoUsados({ mensagem, dados: {}, mapa }).map((n) => n.termo);

  it.each([
    ['não é o NOME_1, é o NOME_2', ['B']],
    ['nao é pro servidor NOME_1, é pro NOME_2', ['B']],
    ['não é o NOME_1 nem o NOME_2, é o NOME_3', ['C']],
    ["it's not NOME_1, it's NOME_2", ['B']],
    ['tira o NOME_1', []],
    ['remove o grupo NOME_1 e o NOME_2', []],
    ['troca o NOME_1 pelo NOME_2', ['B']],
    ['replace NOME_1 with NOME_2', ['B']],
    ['NOME_2 em vez do NOME_1', ['B']],
    ['pro NOME_1, não, pro NOME_2', ['B']],
  ])('%s', (mensagem, esperado) => expect(sobram(mensagem)).toEqual(esperado));

  it.each([
    'libera todos menos o NOME_1',
    'todos, exceto NOME_1',
    'não libera o NOME_1',
    'o NOME_1 não pode acessar',
    'tira o acesso do NOME_1',
    'tira o NOME_1 da origem e põe o NOME_1 no destino',
  ])('ainda faz parte do pedido: %s', (mensagem) => expect(sobram(mensagem)).toEqual(['A']));
});

describe('corrigirMarcadores', () => {
  const mapa = { NOME_1: {}, NOME_2: {}, IP_1: {}, MAC_1: {}, DOMINIO_1: {} };
  const corrigir = (texto, enviado = '', m = mapa) => corrigirMarcadores(texto, { mapa: m, enviado });

  it.each([
    ['NOMA_1', 'NOME_1'],
    ['NOM_2', 'NOME_2'],
    ['NOOME_1', 'NOME_1'],
    ['noma_1', 'NOME_1'],
    ['NOME_01', 'NOME_1'],
    ['grupo NOMA_1 e DOMINO_1', 'grupo NOME_1 e DOMINIO_1'],
    ['NOME_1', 'NOME_1'],
    // Outro número, duas letras ou nada parecido: descarta.
    ['NOMA_3', ''],
    ['NUMA_1', ''],
    ['OBJETO_1', ''],
    // Sem o formato.
    ['group_14', 'group_14'],
    ['SRV-BI', 'SRV-BI'],
    ['AES-256', 'AES-256'],
  ])('%s', (texto, esperado) => expect(corrigir(texto)).toBe(esperado));

  it('dois marcadores parecidos: não corrige, descarta', () => {
    expect(corrigir('NOTE_1', '', { NOME_1: {}, NOTA_1: {} })).toBe('');
  });

  it('escrito pela pessoa: fica, mesmo parecido com um marcador', () => {
    expect(corrigir('VLAN_10', 'na VLAN_10')).toBe('VLAN_10');
    expect(corrigir('VLAN_10', 'na vlan 10')).toBe('VLAN_10');
    expect(corrigir('NOMA_1', 'do NOMA_1 ao NOME_1')).toBe('NOMA_1');
  });

  it('na conversa: nome digitado com cara de marcador, inclusive NOME_1', async () => {
    const r = await conversar([
      'do VLAN_10 pro NOME_1 e o SRV-BI',
      { origem: ['VLAN_10'], destino: ['NOME_1', 'NOME_2'] },
    ]);
    expect(r.interpretacao).toMatchObject({ origem: ['VLAN_10'], destino: ['SRV-BI', 'NOME_1'] });
    // Escrito numa mensagem anterior também vale.
    const dois = await conversar(
      ['da VLAN_10', { origem: ['VLAN_10'] }],
      ['pro SRV-BI', { origem: ['VLAN_10'], destino: ['NOME_1'] }]
    );
    expect(dois.interpretacao.origem).toEqual(['VLAN_10']);
    expect(dois.resposta.removidos).toEqual([]);
  });
});
