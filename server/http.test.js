import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { assinarSessao } from './auth.js';
import { defineEndpoint, HttpError } from './http.js';
import { chamar } from './test/chamar.js';

const tokenPai = assinarSessao({ uuid: 'uuid-pai', destinataria: true });
const tokenFilha = assinarSessao({ uuid: 'uuid-filha', destinataria: false, empresaPai_uuid: 'uuid-pai' });

const handler = defineEndpoint({
  actions: {
    publica: { auth: false, run: async () => ({ ok: true }) },
    soPai: { papeis: ['pai'], run: async ({ sessao }) => ({ sub: sessao.sub }) },
    eco: {
      papeis: ['pai', 'filha'],
      schema: z.object({ nome: z.string().min(1, 'O nome é obrigatório.') }),
      run: async ({ input }) => input,
    },
    conflito: { auth: false, run: async () => Promise.reject(new HttpError(409, 'Duplicado', 'duplicado')) },
    quebra: {
      auth: false,
      run: async () => {
        throw new Error('detalhe interno do banco');
      },
    },
  },
});

describe('defineEndpoint', () => {
  it('405 fora de POST', async () => {
    const r = await chamar(handler, { method: 'GET' });
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('POST');
  });

  it('415 sem JSON', async () => {
    expect((await chamar(handler, { contentType: 'text/plain', body: 'x' })).status).toBe(415);
  });

  it('400 com type desconhecido ou ausente', async () => {
    expect((await chamar(handler, { body: { type: 'naoExiste' } })).body).toMatchObject({
      message: 'Ação desconhecida',
    });
    expect((await chamar(handler, { body: {} })).status).toBe(400);
    // Nome herdado de Object.prototype não é ação.
    expect((await chamar(handler, { body: { type: 'toString' } })).status).toBe(400);
  });

  it('400 com JSON inválido em string', async () => {
    expect((await chamar(handler, { body: '{quebrado' })).status).toBe(400);
  });

  it('401 sem token, com token inválido ou de outro formato', async () => {
    expect((await chamar(handler, { body: { type: 'soPai' } })).status).toBe(401);
    expect((await chamar(handler, { body: { type: 'soPai' }, token: 'lixo' })).status).toBe(401);
  });

  it('403 com papel errado', async () => {
    const r = await chamar(handler, { body: { type: 'soPai' }, token: tokenFilha });
    expect(r.status).toBe(403);
  });

  it('200 com papel certo, tenant vindo do token', async () => {
    const r = await chamar(handler, { body: { type: 'soPai', uuid: 'uuid-de-outra' }, token: tokenPai });
    expect(r).toMatchObject({ status: 200, body: { sub: 'uuid-pai' } });
  });

  it('400 com a mensagem do schema; campos fora do schema são descartados', async () => {
    const r1 = await chamar(handler, { body: { type: 'eco', nome: '' }, token: tokenPai });
    expect(r1).toMatchObject({ status: 400, body: { message: 'O nome é obrigatório.' } });
    const r2 = await chamar(handler, { body: { type: 'eco', nome: 'x', empresa: 'outra' }, token: tokenPai });
    expect(r2.body).toEqual({ nome: 'x' });
  });

  it('HttpError vira { message, code }', async () => {
    const r = await chamar(handler, { body: { type: 'conflito' } });
    expect(r).toMatchObject({ status: 409, body: { message: 'Duplicado', code: 'duplicado' } });
  });

  it('erro inesperado vira 500 genérico sem vazar a mensagem', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await chamar(handler, { body: { type: 'quebra' } });
    expect(r.status).toBe(500);
    expect(r.body.message).toBe('Erro interno');
    expect(JSON.stringify(r.body)).not.toContain('detalhe interno');
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('sempre Cache-Control: no-store', async () => {
    expect((await chamar(handler, { body: { type: 'publica' } })).headers['cache-control']).toBe('no-store');
  });
});
