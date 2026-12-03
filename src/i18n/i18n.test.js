import { describe, expect, it } from 'vitest';
import ptBRSite from './dicionarios/pt-BR';
import enSite from './dicionarios/en';
import appPtBR from './dicionarios/pt-BR/app';
import appEn from './dicionarios/en/app';
import { criarT, ehPlural, variaveisDe } from './traduzir';
import { palpiteDeRegiao, idiomaDaRegiao, moedaDaRegiao, regiaoDoPais } from './regiao';

// Site público + área logada (áreas diferentes: nenhuma chave de topo em comum).
const ptBR = { ...ptBRSite, ...appPtBR };
const en = { ...enSite, ...appEn };

/** Folhas do dicionário: { caminho → tipo e variáveis }. Listas entram com o índice no caminho. */
function folhas(valor, caminho = '', saida = {}) {
  if (typeof valor === 'string') {
    saida[caminho] = { tipo: 'texto', vars: variaveisDe(valor) };
  } else if (ehPlural(valor)) {
    const vars = [...new Set(Object.values(valor).flatMap(variaveisDe))].sort();
    saida[caminho] = { tipo: 'plural', vars };
  } else if (Array.isArray(valor)) {
    saida[caminho] = { tipo: `lista(${valor.length})`, vars: [] };
    valor.forEach((item, i) => folhas(item, `${caminho}[${i}]`, saida));
  } else if (valor && typeof valor === 'object') {
    for (const [chave, item] of Object.entries(valor)) folhas(item, caminho ? `${caminho}.${chave}` : chave, saida);
  } else {
    saida[caminho] = { tipo: typeof valor, vars: [] };
  }
  return saida;
}

describe('dicionários', () => {
  const pt = folhas(ptBR);
  const ing = folhas(en);

  it('pt-BR e en têm exatamente as mesmas chaves (e listas do mesmo tamanho)', () => {
    expect(Object.keys(ing).sort()).toEqual(Object.keys(pt).sort());
  });

  it('cada texto tem as mesmas variáveis {…} e o mesmo tipo nos dois idiomas', () => {
    for (const [caminho, info] of Object.entries(pt)) {
      expect(ing[caminho], caminho).toEqual(info);
    }
  });

  it('nenhum texto vazio', () => {
    const textos = (v) =>
      typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(textos) : [];
    expect(textos(ptBR).filter((t) => !t.trim())).toEqual([]);
    expect(textos(en).filter((t) => !t.trim())).toEqual([]);
  });
});

describe('t()', () => {
  const dic = {
    a: { ola: 'Olá, {nome}!', firewalls: { one: '1 firewall', other: '{n} firewalls' }, lista: ['x {n}', 'y'] },
  };
  const t = criarT({ dicionario: dic, fallback: dic, locale: 'pt-BR' });

  it('interpola e deixa à vista variável que não veio', () => {
    expect(t('a.ola', { nome: 'Ana' })).toBe('Olá, Ana!');
    expect(t('a.ola')).toBe('Olá, {nome}!');
  });

  it('plural pelo Intl.PluralRules com vars.n', () => {
    expect(t('a.firewalls', { n: 1 })).toBe('1 firewall');
    expect(t('a.firewalls', { n: 14 })).toBe('14 firewalls');
    const tEn = criarT({ dicionario: { p: { one: 'one', other: 'other' } }, locale: 'en-US' });
    expect(tEn('p', { n: 0 })).toBe('other'); // en: 0 é plural
  });

  it('listas e objetos são interpolados item a item', () => {
    expect(t('a.lista', { n: 2 })).toEqual(['x 2', 'y']);
  });

  it('chave ausente cai no fallback (pt-BR) e avisa; ausente nos dois devolve a chave', () => {
    const avisos = [];
    const tIng = criarT({
      dicionario: { a: {} },
      fallback: dic,
      locale: 'en-US',
      avisar: (chave) => avisos.push(chave),
    });
    expect(tIng('a.ola', { nome: 'Bo' })).toBe('Olá, Bo!');
    expect(avisos).toEqual(['a.ola']);
    expect(tIng('nao.existe')).toBe('nao.existe');
  });

  it('os dicionários reais resolvem os textos de exemplo', () => {
    const tPt = criarT({ dicionario: ptBR, locale: 'pt-BR' });
    const tEn = criarT({ dicionario: en, fallback: ptBR, locale: 'en-US' });
    expect(tPt('comum.cta.testarPro', { dias: 14 })).toBe('Testar o Pro por 14 dias');
    expect(tEn('comum.cta.testarPro', { dias: 14 })).toBe('Try Pro free for 14 days');
    expect(tPt('precos.card.firewalls', { n: 1 })).toBe('1 firewall');
    expect(tEn('precos.card.firewalls', { n: 20 })).toBe('Up to 20 firewalls');
  });
});

describe('região', () => {
  it('palpite: fuso brasileiro → br; senão pt-BR nos idiomas → br; senão intl', () => {
    expect(palpiteDeRegiao({ fuso: 'America/Sao_Paulo', idiomas: ['en-US'] })).toBe('br');
    expect(palpiteDeRegiao({ fuso: 'America/Noronha' })).toBe('br');
    expect(palpiteDeRegiao({ fuso: 'America/New_York', idiomas: ['en-US', 'pt-BR'] })).toBe('br');
    expect(palpiteDeRegiao({ fuso: 'America/New_York', idiomas: ['en-US'] })).toBe('intl');
    expect(palpiteDeRegiao({ fuso: 'Europe/Lisbon', idiomas: ['pt-PT'] })).toBe('intl');
  });

  it('país → região → moeda e idioma padrão', () => {
    expect(regiaoDoPais('BR')).toBe('br');
    expect(regiaoDoPais('US')).toBe('intl');
    expect(moedaDaRegiao('br')).toBe('BRL');
    expect(moedaDaRegiao('intl')).toBe('USD');
    expect(idiomaDaRegiao('br')).toBe('pt-BR');
    expect(idiomaDaRegiao('intl')).toBe('en');
  });
});
