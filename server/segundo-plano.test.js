import { afterEach, describe, expect, it, vi } from 'vitest';
import { emSegundoPlano } from './segundo-plano.js';

const CONTEXTO = Symbol.for('@vercel/request-context');

afterEach(() => {
  delete globalThis[CONTEXTO];
});

/** Promessa que só termina quando o teste manda. */
function adiada() {
  let resolver;
  const promessa = new Promise((r) => {
    resolver = r;
  });
  return { promessa, resolver };
}

describe('emSegundoPlano (B11)', () => {
  it('na Vercel: entrega a promessa ao waitUntil e não espera por ela', async () => {
    const waitUntil = vi.fn();
    globalThis[CONTEXTO] = { get: () => ({ waitUntil }) };
    const { promessa, resolver } = adiada();

    let terminou = false;
    await emSegundoPlano(promessa.then(() => (terminou = true)));

    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(terminou).toBe(false); // voltou antes do "e-mail" terminar
    resolver();
    await waitUntil.mock.calls[0][0];
    expect(terminou).toBe(true);
  });

  it('sem waitUntil (testes, Node puro): espera a promessa', async () => {
    const { promessa, resolver } = adiada();
    let terminou = false;
    const chamada = emSegundoPlano(promessa.then(() => (terminou = true)));
    resolver();
    await chamada;
    expect(terminou).toBe(true);
  });
});
