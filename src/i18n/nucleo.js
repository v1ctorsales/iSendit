// Estado compartilhado da i18n (contexto, dicionários em memória, estado inicial) e o hook useI18n.
// Separado do provider.jsx para o fast refresh do Vite (arquivo .jsx só exporta componentes).
import { createContext, useContext } from 'react';
import ptBR from './dicionarios/pt-BR/inicial';
import { mesclar } from './mesclar';
import { IDIOMAS, IDIOMA_PADRAO, criarT } from './traduzir';
import { decidirRegiao, idiomaDaRegiao, lerIdiomaManual, lerIdiomaDaSessao } from './regiao';

// pt-BR: a parte da landing/layout vem no pacote inicial e o texto de cada página chega com o chunk dela
// (adicionarTextos). Os outros idiomas são baixados inteiros sob demanda (quem está no Brasil não baixa o inglês).
export const dicionarios = { 'pt-BR': mesclar({}, ptBR) };
const carregadores = {
  en: () => import('./dicionarios/en/index.js').then((m) => m.default),
};

// Textos registrados para um idioma cujo dicionário ainda não foi baixado (ex.: o inglês da área logada,
// que vem no chunk do app): entram assim que o dicionário chegar.
const pendentes = {};

/** Garante o dicionário do idioma em memória. Idioma desconhecido ou falha de rede: fica no pt-BR. */
export function carregarDicionario(idioma) {
  if (dicionarios[idioma]) return Promise.resolve(dicionarios[idioma]);
  const carregar = carregadores[idioma];
  if (!carregar) return Promise.resolve(dicionarios[IDIOMA_PADRAO]);
  return carregar().then((dic) => {
    if (!dicionarios[idioma]) {
      dicionarios[idioma] = mesclar({}, dic);
      for (const parte of pendentes[idioma] ?? []) mesclar(dicionarios[idioma], parte);
      delete pendentes[idioma];
    }
    return dicionarios[idioma];
  });
}

/**
 * Região e idioma iniciais, sem rede (ver regiao.js). Chamado em index.jsx antes do primeiro render.
 * Logado, o idioma salvo da empresa (guardado com a sessão no login) vale mais que tudo; sem ele,
 * a escolha manual deste navegador e por fim a região.
 */
export function estadoInicialI18n() {
  const { regiao, fonte } = decidirRegiao();
  const manual = lerIdiomaManual(IDIOMAS);
  const daEmpresa = lerIdiomaDaSessao(IDIOMAS);
  return {
    regiao,
    fonteRegiao: fonte,
    idioma: daEmpresa ?? manual ?? idiomaDaRegiao(regiao),
    idiomaManual: Boolean(manual),
    idiomaEmpresa: daEmpresa,
  };
}

/*
 * Idioma ativo fora do React (src/lib/api.js manda no header X-Idioma e traduz os erros de rede).
 * O I18nProvider atualiza a cada troca.
 */
let idiomaAtual = IDIOMA_PADRAO;
export const definirIdiomaAtivo = (idioma) => {
  idiomaAtual = IDIOMAS.includes(idioma) ? idioma : IDIOMA_PADRAO;
};
export const idiomaAtivo = () => idiomaAtual;

/** `t` do idioma ativo, para código fora de componentes (api.js). */
export function traduzirAgora(chave, vars) {
  return criarT({ dicionario: dicionarios[idiomaAtual], fallback: dicionarios[IDIOMA_PADRAO] })(chave, vars);
}

const avisados = new Set();
export const avisarEmDev = import.meta.env.DEV
  ? (idioma) => (chave) => {
      if (avisados.has(`${idioma}:${chave}`)) return;
      avisados.add(`${idioma}:${chave}`);
      console.warn(`[i18n] "${chave}" sem tradução em ${idioma}; usando pt-BR.`);
    }
  : () => undefined;

/**
 * Acrescenta textos ao dicionário de um idioma já em memória. Chamado no topo do módulo de cada página
 * (pt-BR), antes do primeiro render dela. O t() lê o dicionário na hora, então não precisa re-renderizar.
 */
export function adicionarTextos(idioma, parte) {
  if (dicionarios[idioma]) mesclar(dicionarios[idioma], parte);
  else (pendentes[idioma] ??= []).push(parte);
}

export const I18nContext = createContext(null);

/** `{ idioma, setIdioma, t, formatarData, formatarNumero, formatarMoeda, moeda, regiao, locale }` */
export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n precisa estar dentro do I18nProvider');
  return ctx;
}
