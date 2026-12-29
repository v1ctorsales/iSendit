import { z } from 'zod';

/*
 * O que os provedores de IA têm em comum: o erro, o tempo limite, a segunda tentativa, o JSON Schema e a conferência da
 * resposta. Nada aqui (nem nos arquivos dos provedores) loga ou repassa o corpo do erro, a mensagem da pessoa, a
 * resposta ou a chave: o erro leva só o motivo, o status e, na cota, os segundos.
 */

export const TEMPO_LIMITE_MS = 20_000;
/** Folga para o raciocínio, que conta no limite de saída dos três provedores. */
export const MAX_TOKENS_PADRAO = 2000;
const TENTATIVAS = 2;

/**
 * `motivo`: 'cota' (com `segundos`, se o provedor informou) | 'indisponivel' | 'recusada' | 'invalida' | 'configuracao'.
 * `repetir`: rede, tempo esgotado ou 5xx (a segunda tentativa é daqui, nunca do SDK).
 * ⚠ `status` é o do PROVEDOR, só para o log: um 401 dele nunca pode virar o 401 da API (o front deslogaria a pessoa).
 */
export class ErroDeIa extends Error {
  constructor(motivo, { status, segundos, repetir = false } = {}) {
    super(`IA: ${motivo}`);
    this.name = 'ErroDeIa';
    this.motivo = motivo;
    this.status = status;
    this.segundos = segundos;
    this.repetir = repetir;
  }
}

/** Segundos inteiros (para cima) de `'2'`, `2.5` ou `'34s'`; undefined no resto (inclusive data HTTP). */
export function lerSegundos(valor) {
  const m = String(valor ?? '')
    .trim()
    .match(/^(\d+(?:\.\d+)?)s?$/);
  return m ? Math.ceil(Number(m[1])) : undefined;
}

/** Status de erro HTTP do provedor → ErroDeIa. 400, 402 e 404: pedido, conta ou modelo errados, não a frase da pessoa. */
export function erroDoStatus(status, { segundos } = {}) {
  if (status === 429) return new ErroDeIa('cota', { status, segundos });
  if (status >= 500) return new ErroDeIa('indisponivel', { status, repetir: true });
  if (status === 413 || status === 422) return new ErroDeIa('invalida', { status });
  if ([400, 401, 402, 403, 404].includes(status)) return new ErroDeIa('configuracao', { status });
  return new ErroDeIa('indisponivel', { status });
}

/** Roda `tentar` e, só em rede, tempo esgotado ou 5xx, mais uma vez. */
export async function comNovaTentativa(tentar) {
  for (let n = 1; ; n++) {
    try {
      return await tentar();
    } catch (err) {
      if (n >= TENTATIVAS || !(err instanceof ErroDeIa) || !err.repetir) throw err;
    }
  }
}

/**
 * POST JSON com tempo limite (vale também para ler o corpo). Devolve `{ status, headers, corpo }`; `corpo` null se não
 * for JSON. Rede e tempo esgotado = ErroDeIa 'indisponivel' que repete.
 */
export async function postJson(url, { headers, corpo }) {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(corpo),
      signal: controle.signal,
    });
    const texto = await res.text();
    return { status: res.status, headers: res.headers, corpo: lerJson(texto) };
  } catch {
    throw new ErroDeIa('indisponivel', { repetir: true });
  } finally {
    clearTimeout(relogio);
  }
}

/** JSON ou null (nunca lança). */
export function lerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

/** Palavras de tamanho e formato: nem todo provedor aceita. Quem garante os limites é o `conferir`. */
const SO_NO_ZOD = new Set(['$schema', 'minLength', 'maxLength', 'pattern', 'format', 'minItems', 'maxItems']);

/** Esquema zod → JSON Schema para o provedor, sem os limites de tamanho. */
export function esquemaJson(esquema) {
  // Dentro de `properties` e `$defs` as chaves são nomes de campos, não palavras do JSON Schema.
  const limpar = (no, saoNomes = false) => {
    if (Array.isArray(no)) return no.map((x) => limpar(x));
    if (!no || typeof no !== 'object') return no;
    return Object.fromEntries(
      Object.entries(no)
        .filter(([k]) => saoNomes || !SO_NO_ZOD.has(k))
        .map(([k, v]) => [k, limpar(v, !saoNomes && (k === 'properties' || k === '$defs'))])
    );
  };
  return limpar(z.toJSONSchema(esquema));
}

/** A conferência final, igual para todos: o esquema zod inteiro, com os tamanhos máximos. */
export function conferir(esquema, valor) {
  const r = esquema.safeParse(valor);
  if (!r.success) throw new ErroDeIa('invalida');
  return r.data;
}

export const contar = (...valores) => valores.reduce((soma, v) => soma + (Number(v) || 0), 0);
