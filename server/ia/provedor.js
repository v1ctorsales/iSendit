import { env } from '../env.js';
import * as anthropic from './anthropic.js';
import { ErroDeIa, MAX_TOKENS_PADRAO } from './comum.js';
import * as gemini from './gemini.js';
import * as groq from './groq.js';

/*
 * O ÚNICO lugar que sabe qual provedor de IA está em uso ("Pedir com IA"). Trocar = mudar as variáveis na Vercel e
 * fazer um deploy. Sem provedor (`provedorAtivo()` null), o recurso some em todo lugar e o resto da API segue igual.
 */

export { ErroDeIa };

/** `limiteDia`: mensagens por dia no iSendIt inteiro, sem IA_LIMITE_DIA. O Groq gratuito aceita 100 chamadas por conta. */
const PROVEDORES = {
  groq: { nome: 'Groq', variavel: 'GROQ_API_KEY', modulo: groq, limiteDia: 60 },
  gemini: { nome: 'Google (Gemini)', variavel: 'GEMINI_API_KEY', modulo: gemini, limiteDia: 1000 },
  anthropic: { nome: 'Anthropic', variavel: 'ANTHROPIC_API_KEY', modulo: anthropic, limiteDia: 1000 },
};

const avisados = new Set();
/** Uma vez por instância, só com nomes de variáveis (nunca valores). */
function avisar(motivo) {
  if (avisados.has(motivo)) return;
  avisados.add(motivo);
  console.warn(`[ia] Pedir com IA desligado: ${motivo}`);
}

/** O provedor em uso, `{ id, nome, modelo, limiteDia }`, ou null = recurso indisponível. `config`: as variáveis (testes). */
export function provedorAtivo(config = env) {
  const id = config.IA_PROVEDOR;
  if (!id) {
    avisar('falta IA_PROVEDOR');
    return null;
  }
  if (!Object.hasOwn(PROVEDORES, id)) {
    avisar('IA_PROVEDOR com valor desconhecido');
    return null;
  }
  const { nome, variavel, modulo, limiteDia } = PROVEDORES[id];
  if (!config[variavel]) {
    avisar(`falta ${variavel}`);
    return null;
  }
  // No nível gratuito, o Google usa os textos e pessoas podem lê-los. A API não diz o nível da chave: alguém confirma.
  if (id === 'gemini' && config.GEMINI_FATURAMENTO_ATIVO !== 'sim') {
    avisar('falta confirmar o faturamento do projeto (GEMINI_FATURAMENTO_ATIVO=sim)');
    return null;
  }
  return { id, nome, modelo: config.IA_MODELO || modulo.MODELO_PADRAO, limiteDia };
}

/**
 * Pede ao provedor em uso que preencha `esquema` (zod; todo campo obrigatório) a partir de `mensagem`.
 * Devolve `{ dados, tokensEntrada, tokensSaida }` ou lança ErroDeIa. No log, só motivo, status, provedor, modelo e
 * duração.
 */
export async function interpretar(
  { sistema, mensagem, esquema, nomeEsquema, maxTokens = MAX_TOKENS_PADRAO },
  config = env
) {
  const ativo = provedorAtivo(config);
  if (!ativo) throw new ErroDeIa('configuracao');
  const { variavel, modulo } = PROVEDORES[ativo.id];
  const inicio = Date.now();
  try {
    return await modulo.interpretar({
      sistema,
      mensagem,
      esquema,
      nomeEsquema,
      maxTokens,
      modelo: ativo.modelo,
      chave: config[variavel],
    });
  } catch (err) {
    // Um erro inesperado também sai sem a mensagem original, que poderia levar texto do pedido.
    const erro = err instanceof ErroDeIa ? err : new ErroDeIa('indisponivel');
    const status = erro.status ? ` status=${erro.status}` : '';
    console.error(
      `[ia] ${erro.motivo}${status} provedor=${ativo.id} modelo=${ativo.modelo} duracao=${Date.now() - inicio}ms`
    );
    throw erro;
  }
}
