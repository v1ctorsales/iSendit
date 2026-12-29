/*
 * O motor do "Pedir com IA": de uma mensagem às mudanças no formulário, sem banco e sem citar nenhum tipo de pedido
 * (server/ia/tipos). Quem chama cuida do acesso, dos limites e de gravar: server/ia/conversa.js e scripts/avaliar-ia.mjs.
 *
 * `conteudo` da conversa (o que fica cifrado em `ia_conversas`): `{ mensagens, mapa, tipo, interpretacao, guardadas }`.
 * - mensagens: as da pessoa, já sem os segredos; mapa: marcador → valor (server/ia/mascarar.js);
 * - tipo: o tipo ativo, ou null. Conversa gravada antes dos tipos não tem a chave: é uma regra;
 * - interpretacao: a do tipo ativo, sem marcadores; guardadas: a dos outros tipos, para voltar sem perder nada.
 */
import { MARCADOR_REGEX } from '../fortios/script.js';
import { ErroDeIa } from './comum.js';
import {
  comMarcadoresCertos,
  emTodoTexto,
  interpretarPedido,
  MENSAGENS_DE_CONTEXTO,
  semMarcadores,
} from './interpretar.js';
import { mascarar, tiposDosMarcadores } from './mascarar.js';
import { acharNaoUsados } from './nao-usados.js';
import { ehTipo, palpite, TIPO_PADRAO, TIPOS } from './tipos/index.js';

export const CONTEUDO_NOVO = Object.freeze({
  mensagens: [],
  mapa: {},
  tipo: null,
  interpretacao: null,
  guardadas: {},
});

const SEM_MUDANCAS = Object.freeze({ mudancas: [], removidos: [], naoUsados: [] });

/** Motivo da IA → texto do comentário no script: sem `ISendIt#`, sem nada que pareça HTML. Vazio se não sobrar nada. */
function comentarioSeguro(texto) {
  let limpo = texto.replace(/[<>]/g, '');
  while (MARCADOR_REGEX.test(limpo)) limpo = limpo.replace(MARCADOR_REGEX, '');
  return limpo.trim();
}

function lerConteudo({ tipo = TIPO_PADRAO, interpretacao = null, guardadas = {}, ...resto }) {
  return { ...resto, tipo: ehTipo(tipo) ? tipo : null, interpretacao, guardadas };
}

/** Torna `tipo` o ativo e guarda a interpretação do que estava ativo. */
function ativar(conteudo, tipo) {
  if (tipo === conteudo.tipo) return conteudo;
  const guardadas = { ...conteudo.guardadas };
  if (conteudo.tipo && conteudo.interpretacao) guardadas[conteudo.tipo] = conteudo.interpretacao;
  const interpretacao = guardadas[tipo] ?? null;
  delete guardadas[tipo];
  return { ...conteudo, tipo, interpretacao, guardadas };
}

/**
 * As chamadas de um pedido, com o mesmo mapa de marcadores e a soma dos tokens. `chamar` devolve `{ lida, naoUsados }`: a
 * interpretação e o que a mensagem citou e ficou fora dela. `conhecidas`: outras interpretações, `[tipo, interpretacao]`, em
 * que um termo citado já pode estar.
 */
function criarChamador({ mapa: inicial, nomes, idioma }) {
  const uso = { mapa: inicial, tokensEntrada: 0, tokensSaida: 0, chamadas: 0 };
  const esconder = (texto) => {
    const r = mascarar(texto, { nomes, mapa: uso.mapa });
    uso.mapa = r.mapa;
    return r.texto;
  };
  const esconderInterpretacao = ([tipo, interpretacao]) => interpretacao && emTodoTexto(tipo, interpretacao, esconder);
  const chamar = async (bloco, { mensagem, anteriores, interpretacao, escolhido, conhecidas = [] }) => {
    const enviado = {
      interpretacao: esconderInterpretacao([bloco, interpretacao]),
      anteriores: anteriores.map(esconder),
      mensagem: esconder(mensagem),
    };
    const tipos = tiposDosMarcadores(JSON.stringify(enviado), uso.mapa);
    uso.chamadas += 1;
    const r = await interpretarPedido(bloco, { ...enviado, tipos, idioma, escolhido });
    uso.tokensEntrada += r.tokensEntrada;
    uso.tokensSaida += r.tokensSaida;
    const textoEnviado = [JSON.stringify(enviado.interpretacao), ...enviado.anteriores, enviado.mensagem].join('\n');
    const dados = comMarcadoresCertos(bloco, r.dados, { mapa: uso.mapa, enviado: textoEnviado });
    const lida = semMarcadores(bloco, dados, uso.mapa);
    const antes = [enviado.interpretacao, ...conhecidas.map(esconderInterpretacao)];
    return {
      lida: { ...lida, finalidade: comentarioSeguro(lida.finalidade) },
      naoUsados: acharNaoUsados({ mensagem: enviado.mensagem, dados, antes, mapa: uso.mapa }),
    };
  };
  return { uso, esconder, chamar };
}

/** O que a interpretação `nova` do tipo muda no formulário, em relação à `anterior`. */
function resolver(tipo, nova, anterior, contexto) {
  const { variosPedidos = false, ...r } = TIPOS[tipo].resolver(nova, anterior, contexto);
  return { ...r, variasRegras: nova.varios_pedidos || variosPedidos };
}

/**
 * Uma mensagem nova. `formularioIntocado`: nada foi preenchido na tela, então o tipo detectado pode valer na hora mesmo com
 * outro ativo; senão, vira só `tipoSugerido`. `segundaChamada()` diz se ainda há cota para a chamada com o bloco certo.
 */
async function lerMensagem({ mensagem, formularioIntocado, conteudo, contexto, chamador, segundaChamada }) {
  const { chamar, esconder } = chamador;
  const anteriores = conteudo.mensagens.slice(-MENSAGENS_DE_CONTEXTO);
  const comMensagem = { ...conteudo, mensagens: [...conteudo.mensagens, mensagem] };
  const pedir = (bloco, interpretacao) => chamar(bloco, { mensagem, anteriores, interpretacao });

  const bloco = conteudo.tipo ?? palpite(esconder(mensagem));
  const primeira = await pedir(bloco, conteudo.interpretacao);
  const { lida } = primeira;
  const resposta = (detectado, extra) => ({
    tipoDetectado: detectado,
    tipoSugerido: null,
    assuntoFora: lida.assunto_fora,
    pergunta: lida.pergunta,
    variasRegras: false,
    ...SEM_MUDANCAS,
    ...extra,
  });

  // "Obrigado" no meio da conversa não desfaz o pedido: só uma resposta sobre um tipo muda a interpretação.
  if (!ehTipo(lida.tipo)) return { conteudo: comMensagem, resposta: resposta(lida.tipo), interpretacao: lida };

  if (conteudo.tipo && lida.tipo !== conteudo.tipo && !formularioIntocado) {
    const extra = { tipoSugerido: lida.tipo, pergunta: '' };
    return { conteudo: comMensagem, resposta: resposta(lida.tipo, extra), interpretacao: lida };
  }

  const novo = ativar(comMensagem, lida.tipo);
  let ultima = primeira;
  if (lida.tipo !== bloco) {
    ultima = (await segundaChamada()) ? await semErroDaIa(() => pedir(lida.tipo, novo.interpretacao)) : null;
    // Sem a segunda leitura: o tipo vale, e a pessoa preenche o formulário.
    if (!ultima) return { conteudo: novo, resposta: resposta(lida.tipo, { pergunta: '' }), interpretacao: lida };
    if (ultima.lida.tipo !== lida.tipo) {
      const extra = { pergunta: ultima.lida.pergunta };
      return { conteudo: comMensagem, resposta: resposta('indefinido', extra), interpretacao: ultima.lida };
    }
  }
  const { lida: nova, naoUsados } = ultima;
  return {
    conteudo: { ...novo, interpretacao: { ...nova, pergunta: '' } },
    resposta: resposta(nova.tipo, {
      pergunta: nova.pergunta,
      ...resolver(nova.tipo, nova, novo.interpretacao, contexto),
      naoUsados,
    }),
    interpretacao: nova,
  };
}

/** A primeira chamada já deu certo: um erro do provedor na segunda não perde o que se sabe. */
async function semErroDaIa(chamar) {
  try {
    return await chamar();
  } catch (err) {
    if (err instanceof ErroDeIa) return null;
    throw err;
  }
}

/**
 * As mensagens já guardadas, lidas como o tipo que a pessoa escolheu. `trocar`: ele vira o ativo. `painel`: só devolve as
 * mudanças (um objeto pedido no meio de uma regra), sem tocar no pedido em andamento.
 */
async function lerComo({ tipo, modo, conteudo, contexto, chamador }) {
  const novo = modo === 'trocar' ? ativar(conteudo, tipo) : conteudo;
  const anterior = modo === 'trocar' ? novo.interpretacao : null;
  const { lida: nova, naoUsados } = await chamador.chamar(tipo, {
    mensagem: conteudo.mensagens.at(-1),
    anteriores: conteudo.mensagens.slice(0, -1),
    interpretacao: anterior,
    escolhido: tipo,
    // O que já está em outro pedido da conversa não ficou de fora.
    conhecidas: Object.entries({
      ...conteudo.guardadas,
      ...(conteudo.tipo && { [conteudo.tipo]: conteudo.interpretacao }),
    }),
  });
  const interpretacao = { ...nova, tipo, pergunta: '' };
  return {
    conteudo: modo === 'trocar' ? { ...novo, interpretacao } : novo,
    resposta: {
      tipoDetectado: tipo,
      tipoSugerido: null,
      assuntoFora: 'nenhum',
      pergunta: nova.pergunta,
      ...resolver(tipo, interpretacao, anterior, contexto),
      naoUsados,
    },
    interpretacao,
  };
}

/**
 * `entrada`: `{ mensagem, formularioIntocado }` ou `{ interpretarComo: { tipo, modo } }`. `contexto`: `{ inventario, apelidos,
 * centralNat }`. Devolve `{ conteudo, resposta, interpretacao, tokensEntrada, tokensSaida, chamadas }` ou lança ErroDeIa. Nunca
 * faz mais de duas chamadas.
 */
export async function processar({ entrada, conteudo: gravado, nomes, contexto, idioma, segundaChamada }) {
  const conteudo = lerConteudo(gravado);
  const chamador = criarChamador({ mapa: conteudo.mapa, nomes, idioma });
  const comum = { conteudo, contexto, chamador };
  const r = entrada.interpretarComo
    ? await lerComo({ ...entrada.interpretarComo, ...comum })
    : await lerMensagem({ ...entrada, ...comum, segundaChamada });
  const { mapa, ...uso } = chamador.uso;
  return {
    ...r,
    conteudo: { ...r.conteudo, mapa },
    resposta: { tipo: r.conteudo.tipo, ...r.resposta },
    ...uso,
  };
}
