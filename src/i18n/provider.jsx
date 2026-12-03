import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatarMoeda as formatarMoedaBase } from '@/config/planos';
import { I18nContext, avisarEmDev, carregarDicionario, definirIdiomaAtivo, dicionarios } from './nucleo';
import { IDIOMAS, IDIOMA_PADRAO, LOCALES, criarT } from './traduzir';
import { idiomaDaRegiao, lerIdiomaManual, moedaDaRegiao, salvarIdiomaManual, salvarPaisDaApi } from './regiao';

const tDoIdioma = (idioma) =>
  criarT({
    dicionario: dicionarios[idioma] ?? dicionarios[IDIOMA_PADRAO],
    fallback: dicionarios[IDIOMA_PADRAO],
    locale: LOCALES[idioma] ?? LOCALES[IDIOMA_PADRAO],
    avisar: avisarEmDev(idioma),
  });

/**
 * Idioma, região e formatação. `inicial` vem de estadoInicialI18n(); index.jsx já carregou o dicionário
 * do idioma inicial, então o primeiro render sai no idioma certo.
 *
 * Ordem do idioma: idioma salvo da empresa logada (definirIdiomaDaEmpresa) → escolha manual neste navegador
 * (seletor do site e do login) → região. Sem login, `idiomaEmpresa` é null e vale a regra do visitante.
 */
export function I18nProvider({ inicial, children }) {
  const [regiao, setRegiao] = useState(inicial.regiao);
  const [fonteRegiao, setFonteRegiao] = useState(inicial.fonteRegiao);
  const [idiomaManual, setIdiomaManual] = useState(inicial.idiomaManual);
  // Idioma em uso: só muda quando o dicionário já está em memória (nada de texto vazio enquanto baixa).
  const [idioma, setIdiomaState] = useState(() => {
    const valido = dicionarios[inicial.idioma] ? inicial.idioma : IDIOMA_PADRAO;
    definirIdiomaAtivo(valido);
    return valido;
  });
  const pedido = useRef(inicial.idioma);
  // Idioma salvo da empresa logada (null = automático ou sem login). Ref para os callbacks estáveis.
  const idiomaEmpresa = useRef(inicial.idiomaEmpresa ?? null);

  const setIdiomaAtivo = useCallback((novo) => {
    definirIdiomaAtivo(novo); // src/lib/api.js manda X-Idioma já na próxima chamada
    setIdiomaState(novo);
  }, []);

  /** Troca o idioma em uso (baixando o dicionário se faltar). Resolve com o `t` do idioma pedido. */
  const trocarIdioma = useCallback(
    (novo) => {
      if (!IDIOMAS.includes(novo)) return Promise.resolve(tDoIdioma(IDIOMA_PADRAO));
      pedido.current = novo;
      if (dicionarios[novo]) {
        setIdiomaAtivo(novo);
        return Promise.resolve(tDoIdioma(novo));
      }
      return carregarDicionario(novo)
        .then(() => {
          if (pedido.current === novo) setIdiomaAtivo(novo);
          return tDoIdioma(novo);
        })
        .catch(() => {
          // Sem rede para baixar o dicionário: o texto atual continua na tela.
          return tDoIdioma(IDIOMA_PADRAO);
        });
    },
    [setIdiomaAtivo]
  );

  /** Escolha do visitante: vale mais que a região e sobrevive ao refresh. */
  const setIdioma = useCallback(
    (novo) => {
      if (!IDIOMAS.includes(novo)) return;
      salvarIdiomaManual(novo);
      setIdiomaManual(true);
      if (!idiomaEmpresa.current) trocarIdioma(novo);
    },
    [trocarIdioma]
  );

  /** Resposta de account/regiao. A região da URL (?regiao=) não é sobrescrita; `null` mantém o palpite. */
  const aplicarPaisDaApi = useCallback(
    (pais) => {
      const nova = salvarPaisDaApi(pais);
      if (!nova || fonteRegiao === 'url') return;
      setFonteRegiao('api');
      if (nova === regiao) return;
      setRegiao(nova);
      if (!idiomaManual && !idiomaEmpresa.current) trocarIdioma(idiomaDaRegiao(nova));
    },
    [fonteRegiao, regiao, idiomaManual, trocarIdioma]
  );

  /**
   * Idioma salvo da empresa logada: no login, quando o account/me chega e ao salvar as Preferências.
   * `null` (automático, ou logout) volta à regra do visitante: escolha manual, senão a região.
   * Resolve com o `t` do idioma que ficou em uso (para o toast já sair no idioma novo).
   */
  const definirIdiomaDaEmpresa = useCallback(
    (valor) => {
      const salvo = IDIOMAS.includes(valor) ? valor : null;
      idiomaEmpresa.current = salvo;
      return trocarIdioma(salvo ?? lerIdiomaManual(IDIOMAS) ?? idiomaDaRegiao(regiao));
    },
    [regiao, trocarIdioma]
  );

  const locale = LOCALES[idioma];
  const moeda = moedaDaRegiao(regiao);

  useEffect(() => {
    document.documentElement.lang = idioma;
    const ogLocale = document.head.querySelector('meta[property="og:locale"]');
    if (ogLocale) ogLocale.setAttribute('content', locale.replace('-', '_'));
  }, [idioma, locale]);

  const valor = useMemo(() => {
    const t = tDoIdioma(idioma);
    return {
      idioma,
      setIdioma,
      t,
      locale,
      regiao,
      fonteRegiao,
      moeda,
      aplicarPaisDaApi,
      definirIdiomaDaEmpresa,
      formatarData: (data, opcoes) => new Intl.DateTimeFormat(locale, opcoes).format(new Date(data)),
      formatarNumero: (numero, opcoes) => new Intl.NumberFormat(locale, opcoes).format(numero),
      /** Moeda da região por padrão; o locale é sempre o do idioma ativo. */
      formatarMoeda: (valorEmDinheiro, moedaEscolhida = moeda) =>
        formatarMoedaBase(valorEmDinheiro, moedaEscolhida, locale),
    };
  }, [idioma, setIdioma, locale, regiao, fonteRegiao, moeda, aplicarPaisDaApi, definirIdiomaDaEmpresa]);

  return <I18nContext.Provider value={valor}>{children}</I18nContext.Provider>;
}
