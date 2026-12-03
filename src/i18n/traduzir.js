// Núcleo da tradução, sem React: resolve a chave, escolhe o plural e interpola `{variáveis}`.
// Usado pelo I18nProvider e pelos testes.

/** Idiomas do iSendIt. O primeiro é o padrão (e o fallback de chave ausente). */
export const IDIOMAS = ['pt-BR', 'en'];
export const IDIOMA_PADRAO = 'pt-BR';

/** Locale do Intl para cada idioma (datas, números, moeda). */
export const LOCALES = { 'pt-BR': 'pt-BR', en: 'en-US' };

const CATEGORIAS_PLURAL = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

/** `{ one, other }` (só categorias do Intl.PluralRules, com `other` obrigatório). */
export function ehPlural(valor) {
  return (
    Boolean(valor) &&
    typeof valor === 'object' &&
    !Array.isArray(valor) &&
    typeof valor.other === 'string' &&
    Object.keys(valor).every((k) => CATEGORIAS_PLURAL.has(k))
  );
}

/** Valor da chave em pontos (`site.hero.titulo`) no dicionário, ou undefined. */
export function resolver(dicionario, chave) {
  let atual = dicionario;
  for (const parte of chave.split('.')) {
    if (atual === null || typeof atual !== 'object' || !Object.hasOwn(atual, parte)) return undefined;
    atual = atual[parte];
  }
  return atual;
}

/** Troca `{nome}` pelo valor; variável ausente fica como está (fácil de ver na tela). */
export function interpolar(texto, vars) {
  if (!vars) return texto;
  return texto.replace(/\{(\w+)\}/g, (inteiro, nome) => (Object.hasOwn(vars, nome) ? String(vars[nome]) : inteiro));
}

/** Variáveis `{...}` de um texto (para o teste de paridade entre idiomas). */
export function variaveisDe(texto) {
  return [...new Set([...texto.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
}

/**
 * Aplica plural e interpolação a um valor do dicionário. Strings, plurais, listas e objetos (ex.: itens de FAQ)
 * são tratados recursivamente; o plural usa `vars.n`.
 */
export function formatarValor(valor, vars, locale) {
  if (typeof valor === 'string') return interpolar(valor, vars);
  if (ehPlural(valor)) {
    const n = Number(vars?.n ?? 0);
    // `zero` explícito vale para 0 em qualquer idioma (no pt-BR, o Intl põe o 0 em `one`: "0 tarefa").
    const categoria = n === 0 && typeof valor.zero === 'string' ? 'zero' : new Intl.PluralRules(locale).select(n);
    return interpolar(valor[categoria] ?? valor.other, vars);
  }
  if (Array.isArray(valor)) return valor.map((v) => formatarValor(v, vars, locale));
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, formatarValor(v, vars, locale)]));
  }
  return valor;
}

/**
 * Cria o `t(chave, vars)` de um idioma. Chave ausente no dicionário cai no `fallback` (pt-BR);
 * ausente nos dois devolve a própria chave. `avisar(chave)` é chamado quando cai no fallback.
 */
export function criarT({ dicionario, fallback, locale, avisar }) {
  return function t(chave, vars) {
    let valor = resolver(dicionario, chave);
    if (valor === undefined && fallback && fallback !== dicionario) {
      valor = resolver(fallback, chave);
      if (avisar) avisar(chave);
    }
    if (valor === undefined) return chave;
    return formatarValor(valor, vars, locale);
  };
}
