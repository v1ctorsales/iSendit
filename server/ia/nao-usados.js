/*
 * O que a pessoa citou na mensagem e a IA não pôs em campo nenhum ("Pedir com IA"), em funções puras. Só avisa: não preenche
 * nada. Trabalha com o texto ainda mascarado, então vale para qualquer tipo de pedido.
 *
 * ⚠ Só vê o que virou marcador (server/ia/mascarar.js): nome fora do inventário, genérico (`HTTPS`) e porta não aparecem aqui.
 */
import { FONTE_DO_MARCADOR as M, MARCADOR, palavra, tipoDoMarcador } from './mascarar.js';

/* ------------------------------------------------------------------ */
/* "não é o A, é o B", "tira o A", "troca o A pelo B"                   */
/* ------------------------------------------------------------------ */

const PREPOSICAO = '(?:(?:de|d[oa]s?|pr[oa]s?|para|n[oa]s?|aos?|à|pel[oa]s?|to|from|for|in|on)\\s+)?';
const ARTIGO = '(?:(?:o|a|os|as|the)\\s+)?';
const COISA =
  '(?:(?:grupo|usu[aá]ri[oa]|servidor|rede|ip|mac|site|dom[ií]nio|objeto|interface|endere[cç]o|group|user|server|network|host|object|address)\\s+(?:d[oea]s?\\s+)?)?';
const varios = (alvo) => `${alvo}(?:\\s+(?:e|nem|ou|and|or|nor)\\s+${alvo})*`;

/**
 * ⚠ Só frases em que a pessoa desistiu do termo. "Todos menos o A", "não libera o A" e "pro A não" ficam de fora de propósito:
 * ali o termo faz parte do pedido, e perdê-lo muda a regra.
 */
const DESISTENCIAS = [
  `(?:n[aã]o\\s+(?:é|e|eh|era)|(?:is|was|it['’]s)\\s+not|(?:isn|wasn)['’]t)\\s+(?:mais\\s+)?${varios(PREPOSICAO + ARTIGO + COISA + M)}`,
  `(?:tir(?:a|e|ar)|remov(?:a|e|er)|retir(?:a|e|ar)|esque(?:ce|ça|cer)|desconsider[ae]|ignor[ae]|forget|drop|ignore|(?:em\\s+vez|no\\s+lugar)\\s+d[eoa]s?|instead\\s+of|rather\\s+than)\\s+${varios(ARTIGO + COISA + M)}`,
  `(?:tro(?:ca|car|que)|substitu(?:i|a|ir)|replace|swap|change)\\s+${ARTIGO}${COISA}${M}(?=\\s+(?:por|pel[oa]s?|para|pr[oa]|with|for|to)\\s)`,
  `${M},\\s*(?:n[aã]o|no)(?=,)`,
].map((fonte) => palavra(fonte));

const marcadoresDe = (texto) => [...String(texto).matchAll(MARCADOR)].map((m) => ({ marcador: m[0], em: m.index }));

/** Os marcadores de que a pessoa desistiu. Vale a última menção: "tira o A da origem e põe o A no destino" ainda quer o A. */
function desistiuDe(mensagem) {
  const posicoes = new Set(
    DESISTENCIAS.flatMap((regex) => [...mensagem.matchAll(regex)]).flatMap((m) =>
      marcadoresDe(m[0]).map(({ em }) => m.index + em)
    )
  );
  const ultima = new Map(marcadoresDe(mensagem).map(({ marcador, em }) => [marcador, em]));
  return new Set([...ultima].filter(([, em]) => posicoes.has(em)).map(([marcador]) => marcador));
}

/* ------------------------------------------------------------------ */

/** Os marcadores nos campos do pedido. A pergunta e o motivo não contam: estar só na descrição não é estar na regra. */
const usadosEm = (interpretacao) =>
  marcadoresDe(JSON.stringify({ ...interpretacao, pergunta: '', finalidade: '' })).map((m) => m.marcador);

/**
 * `[{ termo, tipo }]`, na ordem da mensagem. `mensagem` e `dados` (a resposta da IA) ainda com marcadores; `antes`: as
 * interpretações anteriores, também mascaradas. O que estava nelas e saiu agora foi trocado, e já aparece em `removidos`.
 */
export function acharNaoUsados({ mensagem, dados, antes = [], mapa }) {
  const fora = new Set([...[dados, ...antes].flatMap(usadosEm), ...desistiuDe(mensagem)]);
  return [...new Set(marcadoresDe(mensagem).map((m) => m.marcador))]
    .filter((marcador) => !fora.has(marcador))
    .map((marcador) => ({ termo: mapa[marcador].valor, tipo: tipoDoMarcador(marcador, mapa) }))
    .filter(({ tipo }) => tipo);
}
