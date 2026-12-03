import { describe, expect, it } from 'vitest';
import { _MENSAGENS, ehChave, idiomaValido, m, msg, traduzir } from './i18n.js';

/** Todas as chaves (folhas) com o texto. */
function folhas(obj, prefixo = '') {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' ? folhas(v, `${prefixo}${k}.`) : [[`${prefixo}${k}`, v]]
  );
}
const variaveis = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();

describe('server/i18n', () => {
  it('pt-BR e en têm as mesmas chaves e as mesmas {variáveis}, sem texto vazio', () => {
    const pt = Object.fromEntries(folhas(_MENSAGENS['pt-BR']));
    const en = Object.fromEntries(folhas(_MENSAGENS.en));
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
    for (const [chave, texto] of Object.entries(pt)) {
      expect(texto.trim(), chave).not.toBe('');
      expect(en[chave].trim(), chave).not.toBe('');
      expect(variaveis(en[chave]), chave).toEqual(variaveis(texto));
    }
  });

  it('idiomaValido: só pt-BR e en; o resto vira pt-BR', () => {
    expect(idiomaValido('en')).toBe('en');
    expect(idiomaValido(['en'])).toBe('en');
    for (const v of ['EN', 'en-US', 'fr', '', null, undefined, 1]) expect(idiomaValido(v)).toBe('pt-BR');
  });

  it('msg: rótulo com e sem maiúscula, variáveis e fallback', () => {
    expect(msg('pt-BR', 'validacao.max', { rotulo: 'porta', max: 10 })).toBe(
      'A porta deve ter no máximo 10 caracteres.'
    );
    expect(msg('en', 'validacao.informe', { rotulo: 'localidade' })).toBe('Enter the site.');
    expect(msg('en', 'nao.existe')).toBe('nao.existe');
    expect(ehChave('http.papel')).toBe(true);
    expect(ehChave('Duplicado')).toBe(false);
  });

  it('traduzir: marcador vira texto no idioma; texto comum passa como está', () => {
    const marcador = m('validacao.senhaMin', { min: 6 });
    expect(traduzir('en', marcador)).toBe('The password must be at least 6 characters.');
    expect(traduzir('pt-BR', marcador)).toBe('A senha deve ter pelo menos 6 caracteres.');
    expect(traduzir('en', 'O nome é obrigatório.')).toBe('O nome é obrigatório.');
  });
});
