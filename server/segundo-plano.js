import { waitUntil } from '@vercel/functions';

/** Mesmo símbolo que o @vercel/functions lê: o contexto da requisição que o runtime da Vercel injeta. */
const CONTEXTO_VERCEL = Symbol.for('@vercel/request-context');

/**
 * Roda `promessa` depois da resposta (B11): na Vercel, com `waitUntil` a função continua viva até a
 * promessa terminar, sem segurar a resposta. Onde não houver `waitUntil` (testes, Node puro), espera
 * aqui mesmo, para a promessa não ser cortada.
 * A promessa NÃO pode rejeitar: quem chama trata o próprio erro (ex.: só loga a falha do e-mail).
 */
export async function emSegundoPlano(promessa) {
  const temWaitUntil = typeof globalThis[CONTEXTO_VERCEL]?.get?.()?.waitUntil === 'function';
  if (temWaitUntil) {
    waitUntil(promessa);
    return;
  }
  await promessa;
}
