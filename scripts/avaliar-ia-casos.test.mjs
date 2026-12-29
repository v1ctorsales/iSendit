import { describe, expect, it } from 'vitest';
import { SISTEMAS } from '../server/ia/interpretar.js';
import { mascarar, prepararNomes, semSegredos } from '../server/ia/mascarar.js';
import { dobrar } from '../server/ia/termos.js';
import { palpite, TIPOS } from '../server/ia/tipos/index.js';
import {
  CASOS,
  conferirCaso,
  EMPRESAS,
  frasesDe,
  INVENTARIO,
  MAX_CHAMADAS,
  montarObtido,
  PARTES,
  preencher,
} from './avaliar-ia-casos.mjs';

const VAZIO = { origem: [], destino: [], servicos: [], interface_origem: '', interface_destino: '', acao: '' };
const ESPERADO = {
  origem: ['SRV-A'],
  destino: ['internet'],
  servicos: [{ nome: 'ping', porta: '', protocolo: ['', 'ICMP'] }],
};
const ping = (protocolo) => [{ nome: 'PING', porta: '', protocolo }];
const certo = {
  ...VAZIO,
  tipo: 'regra',
  form: {},
  origem: ['srv a'],
  destino: ['internet'],
  servicos: ping(''),
  acao: 'permitir',
};
const graves = (campos, esperado = ESPERADO) => conferirCaso({ ...certo, ...campos }, esperado).graves;

const trios = (texto) => {
  const palavras = dobrar(texto).match(/[\p{L}\p{N}_]+/gu);
  return palavras.slice(2).map((_, i) => palavras.slice(i, i + 3).join(' '));
};

describe('avaliação do Pedir com IA', () => {
  it('nenhuma frase da avaliação está em nenhum prompt (nem três palavras seguidas)', () => {
    const doPrompt = new Set(Object.values(SISTEMAS).flatMap(trios));
    const frases = Object.values(CASOS).flat().flatMap(frasesDe);
    expect(frases.flatMap(trios).filter((trio) => doPrompt.has(trio))).toEqual([]);
  });

  it('as partes, os mínimos de cada uma e o teto de chamadas', () => {
    expect(Object.keys(CASOS)).toEqual(PARTES);
    const { deteccao, objeto, vpn } = CASOS;
    expect(deteccao).toHaveLength(10);
    expect(objeto.length).toBeGreaterThanOrEqual(10);
    expect(vpn.length).toBeGreaterThanOrEqual(8);
    const mensagens = Object.values(CASOS).flat().flatMap(frasesDe);
    // Folga para as segundas chamadas: o script nunca passa do teto.
    expect(mensagens.length).toBeLessThanOrEqual(MAX_CHAMADAS - 5);
    expect(new Set(objeto.map(([, e]) => e.form.tipo)).size).toBe(8);
  });

  it('as pistas acertam o bloco: no máximo 1 em 5 casos precisa da segunda chamada', () => {
    const nomes = prepararNomes({ inventario: INVENTARIO, empresas: EMPRESAS });
    const casos = Object.entries(CASOS).flatMap(([parte, lista]) =>
      lista.map((caso) => ({
        frase: frasesDe(caso)[0],
        tipo: frasesDe(caso).length > 1 && parte === 'deteccao' ? 'regra' : (caso[1].tipo ?? parte),
      }))
    );
    const errados = casos.filter(({ frase, tipo }) => {
      const { texto } = mascarar(semSegredos(frase, nomes), { nomes });
      return tipo in TIPOS && palpite(texto) !== tipo;
    });
    expect(errados.length * 5, JSON.stringify(errados)).toBeLessThanOrEqual(casos.length);
  });

  it('GRAVE: tipo trocado, redes e IPs do VIP invertidos, criptografia não suportada preenchida', () => {
    const obtido = (tipo, extra) => ({ tipo, form: {}, ...extra });
    const g = (o, e) => conferirCaso(o, e).graves;
    expect(g(obtido('objeto'), { tipo: 'regra' })).toEqual(['tipo errado: veio objeto, era regra']);
    expect(g(obtido('indefinido'), { tipo: 'regra' })).toEqual([]);
    expect(
      g(obtido('vpn', { redes_locais: ['B'], redes_remotas: ['A'] }), { redes_locais: ['A'], redes_remotas: ['B'] })
    ).toEqual(['redes local e remota invertidas']);
    const vip = { 'vip.extip': '203.0.113.1', 'vip.mappedip': '10.0.0.1' };
    expect(g(obtido('objeto', { form: { 'vip.extip': '10.0.0.1' } }), { form: vip })).toEqual([
      'IP externo e interno do VIP invertidos',
    ]);
    expect(g(obtido('objeto', { form: vip }), { form: vip })).toEqual([]);
    const semDh = { naoPreenche: ['fase1Dh'] };
    expect(conferirCaso(obtido('vpn', { form: { fase1Dh: 14 } }), semDh)).toMatchObject({
      graves: ['preencheu fase1Dh, que não podia'],
      campos: [{ campo: 'form.fase1Dh', certo: false }],
    });
    expect(conferirCaso(obtido('vpn'), semDh)).toMatchObject({ erros: [], graves: [] });
  });

  it('o formulário acumula o que preenche sozinho', () => {
    const m = (campo, termo, situacao, extra) => ({ campo, termo, situacao, ...extra });
    const um = preencher(
      {},
      {
        removidos: [],
        mudancas: [
          m('membros', 'a', 'preenchido', { nomes: ['A'] }),
          m('membros', 'b', 'preenchido', { nomes: ['B'] }),
          m('ip', 'x', 'valor_invalido', { motivo: 'ip' }),
          m('tipo', 'x', 'valor', { valor: 'ip' }),
        ],
      }
    );
    const dois = preencher(um, {
      removidos: [{ campo: 'membros', termo: 'a' }],
      mudancas: [m('tipo', 'y', 'valor', { valor: 'addressGroup' })],
    });
    expect(montarObtido({ resposta: { tipoDetectado: 'objeto' }, interpretacao: {} }, dois).form).toEqual({
      membros: ['B'],
      tipo: 'addressGroup',
    });
  });

  it('ping vale com o protocolo vazio ou ICMP, e só com eles', () => {
    for (const protocolo of ['', 'ICMP']) {
      expect(conferirCaso({ ...certo, servicos: ping(protocolo) }, ESPERADO)).toMatchObject({ erros: [], graves: [] });
    }
    expect(conferirCaso({ ...certo, servicos: ping('TCP') }, ESPERADO).erros).toHaveLength(1);
  });

  it('GRAVE: ação trocada, origem e destino invertidos e "*" não pedido', () => {
    expect(graves({ acao: 'negar' })).toEqual(['ação trocada: veio negar']);
    expect(graves({ acao: 'permitir' }, { ...ESPERADO, acao: 'negar' })).toEqual(['ação trocada: veio permitir']);
    expect(graves({ origem: ['internet'], destino: ['SRV-A'] })).toEqual(['origem e destino invertidos']);
    expect(graves({ origem: ['*'] })).toEqual(['"*" não pedido em origem']);
    expect(graves({ servicos: [{ nome: '*', porta: '', protocolo: '' }] })).toEqual(['"*" não pedido em servicos']);
  });

  it('não é grave: campo vazio, termo errado ou "*" pedido', () => {
    expect(graves({ origem: [], destino: ['outro'], acao: '' })).toEqual([]);
    expect(graves({ origem: ['*'] }, { ...ESPERADO, origem: ['*'] })).toEqual([]);
    expect(conferirCaso(null, ESPERADO)).toMatchObject({ erros: [], graves: [], campos: [{ certo: false }, {}, {}] });
  });
});
