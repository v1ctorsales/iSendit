/*
 * O que a pessoa escreveu → o que pode sair para a IA, em funções puras. Endereços, nomes do inventário e nomes das
 * empresas viram marcadores (`IP_1`, `NOME_2`); segredos viram `[SEGREDO]` e se perdem de propósito.
 *
 * O mapa é da conversa: `{ IP_1: { valor, tipos } }`. O mesmo valor tem sempre o mesmo marcador. Só o marcador e os tipos
 * vão para a IA. ⚠ Tudo o que é enviado passa por aqui, inclusive a interpretação anterior (server/ia/conversa.js).
 */
import { isIPv6 } from 'node:net';
import { SEGREDO, tirarSegredos } from '../segredos.js';
import { dobrar, ehGenerica, lerTermo } from './termos.js';

const TIPO_DA_CATEGORIA = {
  endereco: 'endereço',
  grupo_endereco: 'grupo de endereços',
  vip: 'VIP',
  grupo_vip: 'grupo de VIPs',
  servico: 'serviço',
  grupo_servico: 'grupo de serviços',
  usuario: 'usuário',
  grupo_usuario: 'grupo de usuários',
};
const OUTRO = 'outro objeto do firewall';
const LETRA = /[\p{L}\p{N}]/u;
const FORA_DE_PALAVRA = ['(?<![\\p{L}\\p{N}])', '(?![\\p{L}\\p{N}])'];
export const palavra = (fonte, flags = 'giu') => new RegExp(FORA_DE_PALAVRA.join(`(?:${fonte})`), flags);

/* ------------------------------------------------------------------ */
/* Nomes a esconder                                                    */
/* ------------------------------------------------------------------ */

/** Minúsculas, sem acento, separadores iguais, e a posição de cada caractere no texto original. */
function dobrarComPosicoes(texto) {
  let dobrado = '';
  const posicoes = [];
  let i = 0;
  for (const c of texto) {
    const d = /[\s_-]/.test(c) ? '-' : dobrar(c);
    dobrado += d;
    for (let k = 0; k < d.length; k++) posicoes.push(i);
    i += c.length;
  }
  return { dobrado, posicoes };
}
const chaveDoNome = (nome) => dobrarComPosicoes(String(nome ?? '').trim()).dobrado;

/**
 * Nomes do inventário (3 caracteres ou mais, menos os genéricos) e das empresas, os mais longos primeiro:
 * `[{ chave, prefixo, tipos }]`. `inventario`: o de `carregarInventario`.
 */
export function prepararNomes({ inventario, empresas = [] }) {
  const nomes = new Map();
  const juntar = (nome, prefixo, tipo, minimo) => {
    const chave = chaveDoNome(nome);
    if (chave.length < minimo || ehGenerica(nome)) return;
    const atual = nomes.get(chave);
    if (!atual) nomes.set(chave, { chave, prefixo, tipos: new Set([tipo]) });
    else if (atual.prefixo === prefixo) atual.tipos.add(tipo);
  };
  for (const o of inventario.objetos) juntar(o.nome, 'NOME', TIPO_DA_CATEGORIA[o.categoria ?? 'endereco'] ?? OUTRO, 3);
  for (const i of inventario.interfaces) {
    const detalhes = Object.entries(i.detalhes ?? {}).flatMap(([membro, d]) => [membro, d?.alias]);
    for (const nome of [i.nome, i.alias, ...(i.membros ?? []), ...detalhes]) {
      if (nome) juntar(nome, 'NOME', 'interface', 3);
    }
  }
  for (const nome of empresas) if (nome) juntar(nome, 'EMPRESA', 'empresa', 2);
  return [...nomes.values()]
    .map((n) => ({ ...n, tipos: [...n.tipos] }))
    .sort((a, b) => b.chave.length - a.chave.length);
}

/* ------------------------------------------------------------------ */
/* Pedaços: texto ainda aberto (string) ou já trocado (`{ marcador }`)  */
/* ------------------------------------------------------------------ */

/** Troca trechos `[{ inicio, fim, marcador }]` (em ordem, sem sobreposição) de um texto. */
function recortar(texto, trechos) {
  const saida = [];
  let pos = 0;
  for (const { inicio, fim, marcador } of trechos) {
    saida.push(texto.slice(pos, inicio), { marcador });
    pos = fim;
  }
  saida.push(texto.slice(pos));
  return saida.filter((p) => p !== '');
}

const emCadaTexto = (pedacos, trechosDe) =>
  pedacos.flatMap((p) => (typeof p === 'string' ? recortar(p, trechosDe(p)) : [p]));

/** Trechos que casam com a regex. `ler(valor)` devolve o que esconder (o próprio valor ou um começo dele) ou null. */
const porRegex =
  (regex, marcar, ler = (v) => v) =>
  (texto) =>
    [...texto.matchAll(regex)].flatMap((m) => {
      const valor = ler(m[0]);
      return valor ? [{ inicio: m.index, fim: m.index + valor.length, marcador: marcar(valor) }] : [];
    });

/* ------------------------------------------------------------------ */
/* Segredos                                                            */
/* ------------------------------------------------------------------ */

const chaves = (nomes) => nomes.map((n) => n.chave);

/** O texto com os segredos trocados por `[SEGREDO]`: é assim que a mensagem é guardada. */
export const semSegredos = (texto, nomes) => tirarSegredos(texto, chaves(nomes)).texto;

/* ------------------------------------------------------------------ */
/* Endereços                                                           */
/* ------------------------------------------------------------------ */

const OCTETO = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)';
const V4 = '\\d{1,3}(?:\\.\\d{1,3}){3}';
const URL_COMPLETA = palavra('[a-z][a-z0-9+.-]*://[^\\s,;<>"\']+');
const EMAIL = palavra('[\\p{L}\\p{N}._%+-]+@[\\p{L}\\p{N}.-]*[\\p{L}\\p{N}]');
const IPV6 = /(?<![\p{L}\p{N}:.])[0-9a-f:][0-9a-f:.]+(?:%\w+)?(?:\/\d{1,3})?/giu;
// Com máscara ou faixa, um valor só. Três números (`192.168.10`, `10.0.0.x`) também escondem a rede.
const IPV4 = palavra(
  `${V4}(?:\\s*[-–]\\s*${V4}|[-–]${OCTETO}|\\s*/\\s*${V4}|\\s*/\\s*\\d{1,2}|\\s+255(?:\\.\\d{1,3}){3})?|\\d{1,3}(?:\\.\\d{1,3}){2}(?:\\.[x*])?`
);
const MAC = palavra('[0-9a-f]{2}([:-])[0-9a-f]{2}(?:\\1[0-9a-f]{2}){4}|[0-9a-f]{4}\\.[0-9a-f]{4}\\.[0-9a-f]{4}');
const DOMINIO = palavra(
  '(?:[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_-]*[\\p{L}\\p{N}])?\\.)+\\p{L}{2,}(?:(?::\\d+)?/[^\\s,;<>"\']*)?'
);

function lerIpv6(candidato) {
  const valor = candidato.replace(/[.:]$/, (c) => (candidato.endsWith('::') ? c : ''));
  return isIPv6(valor.replace(/\/\d+$/, '').replace(/%\w+$/, '')) ? valor : null;
}

const PREFIXOS = 'EMAIL|IP|MAC|DOMINIO|NOME|EMPRESA';
export const FONTE_DO_MARCADOR = `(?:${PREFIXOS})_\\d+`;
export const MARCADOR = palavra(FONTE_DO_MARCADOR);
/** Qualquer coisa com o formato de um marcador: letras, `_` e número. */
const FORMATO = /(?<![\p{L}\p{N}_])(\p{L}+)_(\d+)(?![\p{L}\p{N}])/gu;
const TIPO_DO_PREFIXO = { EMAIL: 'e-mail', IP: 'IP', MAC: 'MAC', DOMINIO: 'domínio' };

/* ------------------------------------------------------------------ */
/* Ida e volta                                                         */
/* ------------------------------------------------------------------ */

const montar = (pedacos) => pedacos.map((p) => (typeof p === 'string' ? p : p.marcador)).join('');

function trechosDosNomes(texto, nomes, marcar) {
  const { dobrado, posicoes } = dobrarComPosicoes(texto);
  const usado = new Array(dobrado.length).fill(false);
  const trechos = [];
  for (const nome of nomes) {
    const tamanho = nome.chave.length;
    for (let i = dobrado.indexOf(nome.chave); i >= 0; i = dobrado.indexOf(nome.chave, i + 1)) {
      const fim = i + tamanho;
      if (LETRA.test(dobrado[i - 1] ?? '') || LETRA.test(dobrado[fim] ?? '')) continue;
      if (usado.slice(i, fim).includes(true)) continue;
      usado.fill(true, i, fim);
      const [de, ate] = [posicoes[i], posicoes[fim] ?? texto.length];
      trechos.push({ inicio: de, fim: ate, nome });
    }
  }
  // Os marcadores são numerados na ordem do texto.
  return trechos
    .sort((a, b) => a.inicio - b.inicio)
    .map(({ inicio, fim, nome }) => ({ inicio, fim, marcador: marcar(texto.slice(inicio, fim), nome) }));
}

/**
 * `{ texto, mapa }`: o texto com marcadores e o mapa da conversa atualizado (o de entrada não muda). `nomes`: o de
 * `prepararNomes`.
 */
export function mascarar(texto, { nomes, mapa = {} }) {
  const novo = { ...mapa };
  const marcadorDe = (prefixo, valor, tipos) => {
    const chave = chaveDoNome(valor);
    const existente = Object.keys(novo).find(
      (m) => m.startsWith(`${prefixo}_`) && chaveDoNome(novo[m].valor) === chave
    );
    const marcador =
      existente ?? `${prefixo}_${Object.keys(novo).filter((m) => m.startsWith(`${prefixo}_`)).length + 1}`;
    novo[marcador] = { valor: novo[marcador]?.valor ?? valor, tipos };
    return marcador;
  };
  // Um objeto pode se chamar `10.0.0.5` ou `ssl.root`: o marcador leva também o tipo dele.
  const deTipo = (prefixo) => (valor) => {
    const chave = chaveDoNome(valor);
    const doNome = nomes.find((n) => n.chave === chave)?.tipos ?? [];
    return marcadorDe(prefixo, valor, [TIPO_DO_PREFIXO[prefixo], ...doNome]);
  };
  const deUrl = (valor) => deTipo(lerTermo(valor).tipo === 'ip' ? 'IP' : 'DOMINIO')(valor);

  let pedacos = [semSegredos(texto, nomes)];
  for (const trechosDe of [
    porRegex(URL_COMPLETA, deUrl, (v) => v.replace(/[.:!?)\]]+$/, '')),
    porRegex(EMAIL, deTipo('EMAIL')),
    porRegex(IPV6, deTipo('IP'), lerIpv6),
    porRegex(IPV4, deTipo('IP')),
    porRegex(MAC, deTipo('MAC')),
    porRegex(DOMINIO, deTipo('DOMINIO')),
    (t) => trechosDosNomes(t, nomes, (valor, n) => marcadorDe(n.prefixo, valor, n.tipos)),
    // `IP_1` digitado pela pessoa: vira um marcador próprio, para não ser confundido com o do mapa.
    porRegex(MARCADOR, (valor) => marcadorDe('NOME', valor, ['texto'])),
  ]) {
    pedacos = emCadaTexto(pedacos, trechosDe);
  }
  return { texto: montar(pedacos), mapa: novo };
}

/** No máximo uma letra trocada, a mais ou a menos. */
function quaseIgual(a, b) {
  const [menor, maior] = [Math.min(a.length, b.length), Math.max(a.length, b.length)];
  let inicio = 0;
  while (inicio < menor && a[inicio] === b[inicio]) inicio++;
  let fim = 0;
  while (fim < menor - inicio && a.at(-1 - fim) === b.at(-1 - fim)) fim++;
  return maior - inicio - fim <= 1;
}

/**
 * Marcador que a IA copiou errado (`NOMA_1`): vira o do mapa com o mesmo número e até uma letra de diferença, se for um só;
 * senão, some. `enviado`: o texto que a IA recebeu. O que está nele a pessoa escreveu (`VLAN_10`) e fica como está.
 */
export function corrigirMarcadores(texto, { mapa, enviado }) {
  const escrito = dobrarComPosicoes(enviado).dobrado;
  const foiEscrito = (termo) => palavra(chaveDoNome(termo), 'u').test(escrito);
  return texto.replace(FORMATO, (termo, prefixo, numero) => {
    const [nome, exato] = [prefixo.toUpperCase(), termo.toUpperCase()];
    if (Object.hasOwn(mapa, exato)) return exato;
    // Em minúsculas, só o que lembra um marcador: `group_14` não é um.
    const suspeito = prefixo === nome || PREFIXOS.split('|').some((p) => quaseIgual(nome, p));
    if (!suspeito || foiEscrito(termo)) return termo;
    const parecidos = Object.keys(mapa).filter((m) => {
      const [p, n] = m.split('_');
      return Number(n) === Number(numero) && quaseIgual(nome, p);
    });
    return parecidos.length === 1 ? parecidos[0] : '';
  });
}

/** A volta. Marcador que não está no mapa (a IA inventou) e `[SEGREDO]` somem. */
export function desmascarar(texto, mapa) {
  return String(texto ?? '')
    .replaceAll(SEGREDO, '')
    .replace(MARCADOR, (m) => {
      const marcador = m.toUpperCase();
      return Object.hasOwn(mapa, marcador) ? mapa[marcador].valor : '';
    })
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

/** "todos menos IP_1" é o contrário de IP_1: não pode virar só o endereço. */
const EXCLUSAO = palavra('exceto|menos|fora|sem|não|nao|except|but|not|without', 'iu');
const ENDERECO_SOLTO = /(?<![^\s("'])(?:IP|MAC|DOMINIO)_\d+(?=[)"',.;:!?]*(?:\s|$))/iu;

/**
 * Termo com um só marcador, de IP, MAC ou domínio, e outras palavras → só o marcador. Fica como está com dois ou mais, com o
 * marcador colado em outra coisa (`*.DOMINIO_1`) ou com uma exclusão.
 */
export function soOMarcador(termo, mapa) {
  const marcadores = termo.match(MARCADOR) ?? [];
  const endereco = ENDERECO_SOLTO.exec(termo)?.[0].toUpperCase();
  if (marcadores.length !== 1 || !endereco || !Object.hasOwn(mapa, endereco) || EXCLUSAO.test(termo)) return termo;
  return endereco;
}

const CATEGORIAS = new Map([
  ...Object.entries(TIPO_DA_CATEGORIA).map(([categoria, tipo]) => [tipo, categoria]),
  ['interface', 'interface'],
]);

/**
 * O tipo de um marcador para a tela: a categoria do inventário, se for uma só (`grupo_usuario`, `interface`); senão, `ip`,
 * `mac`, `dominio` ou `nome`. Null para nome de empresa e e-mail solto: não são campo de nenhum pedido.
 */
export function tipoDoMarcador(marcador, mapa) {
  const prefixo = marcador.split('_')[0];
  const categorias = mapa[marcador].tipos.map((t) => CATEGORIAS.get(t)).filter(Boolean);
  if (prefixo === 'EMPRESA' || (prefixo === 'EMAIL' && !categorias.length)) return null;
  if (categorias.length === 1) return categorias[0];
  return prefixo === 'EMAIL' ? 'nome' : prefixo.toLowerCase();
}

/** Os marcadores que aparecem no texto, com os tipos: `{ NOME_1: 'endereço' }`. É tudo o que a IA sabe deles. */
export function tiposDosMarcadores(texto, mapa) {
  const usados = new Set(String(texto).match(MARCADOR) ?? []);
  return Object.fromEntries(
    [...usados].filter((m) => Object.hasOwn(mapa, m)).map((m) => [m, mapa[m].tipos.join(', ')])
  );
}
