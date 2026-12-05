import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { assinarSessao } from './auth.js';
import { defineEndpoint, HttpError } from './http.js';
import { chamar } from './test/chamar.js';

// defineEndpoint carrega o usuário da sessão do banco (012, RPC sessao_usuario).
const { banco } = vi.hoisted(() => ({ banco: { atual: null } }));
vi.mock('./supabase.js', async (original) => {
  const { criarBancoFalso } = await import('./test/fake-supabase.js');
  banco.atual = criarBancoFalso();
  return { ...(await original()), supabase: banco.atual };
});

const PAI = { uuid: 'uuid-pai', destinataria: true, empresaPai_uuid: null };
const FILHA = { uuid: 'uuid-filha', destinataria: false, empresaPai_uuid: 'uuid-pai' };
const usr = (id, empresa, perfil, extra) => ({
  id,
  empresa_uuid: empresa,
  email: 'enc:v1:x',
  email_hash: id,
  perfil,
  dono: perfil === 'admin' && id === empresa,
  convite_pendente: false,
  sessao_versao: 1,
  ...extra,
});
const assinar = (empresa, id, perfil, v = 1) => assinarSessao({ empresa, usuario: { id, perfil, sessao_versao: v } });

const tokenPai = assinar(PAI, 'uuid-pai', 'admin');
const tokenFilha = assinar(FILHA, 'uuid-filha', 'admin');
const tokenAnalista = assinar(PAI, 'usr-analista', 'analista');

beforeEach(() => {
  banco.atual.reset({
    empresas: [
      { id: 1, ...PAI },
      { id: 2, ...FILHA },
    ],
    usuarios: [
      usr('uuid-pai', 'uuid-pai', 'admin'),
      usr('uuid-filha', 'uuid-filha', 'admin'),
      usr('usr-analista', 'uuid-pai', 'analista'),
      usr('usr-pendente', 'uuid-pai', 'analista', { convite_pendente: true }),
    ],
  });
});
const usuarioDb = (id) => banco.atual.linhas('usuarios').find((u) => u.id === id);

const handler = defineEndpoint({
  actions: {
    publica: { auth: false, run: async () => ({ ok: true }) },
    soPai: { papeis: ['pai'], run: async ({ sessao }) => ({ sub: sessao.sub }) },
    soAdmin: { papeis: ['pai'], run: async () => ({ ok: true }) },
    todos: {
      papeis: ['pai', 'filha'],
      perfis: ['admin', 'analista'],
      run: async ({ sessao }) => ({ perfil: sessao.perfil, usuario: sessao.usuario, papel: sessao.papel }),
    },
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

  it('perfis: padrão só admin (403 perfil); analista onde a ação permite', async () => {
    expect(await chamar(handler, { body: { type: 'soAdmin' }, token: tokenAnalista })).toMatchObject({
      status: 403,
      body: { code: 'perfil' },
    });
    expect((await chamar(handler, { body: { type: 'soAdmin' }, token: tokenPai })).status).toBe(200);
    expect(await chamar(handler, { body: { type: 'todos' }, token: tokenAnalista })).toMatchObject({
      status: 200,
      body: { perfil: 'analista', usuario: 'usr-analista', papel: 'pai' },
    });
  });

  it('papel e perfil vêm do banco, não do token', async () => {
    usuarioDb('usr-analista').perfil = 'admin';
    expect((await chamar(handler, { body: { type: 'soAdmin' }, token: tokenAnalista })).status).toBe(200);
    // Token de admin de um usuário rebaixado: 403 já na próxima requisição.
    usuarioDb('uuid-pai').perfil = 'analista';
    expect((await chamar(handler, { body: { type: 'soAdmin' }, token: tokenPai })).body.code).toBe('perfil');
    // Papel do token (pai) num usuário cuja empresa virou filha no banco: vale o banco.
    banco.atual.linhas('empresas')[0].destinataria = false;
    expect((await chamar(handler, { body: { type: 'soPai' }, token: tokenPai })).body.code).toBe('papel');
  });

  it('401 sessao_invalida: usuário removido, pendente, versão trocada ou de outra empresa', async () => {
    const r401 = async (token) =>
      expect(await chamar(handler, { body: { type: 'todos' }, token })).toMatchObject({
        status: 401,
        body: { code: 'sessao_invalida' },
      });
    await r401(assinar(PAI, 'nao-existe', 'admin'));
    await r401(assinar(PAI, 'usr-pendente', 'analista'));
    await r401(assinar(PAI, 'usr-analista', 'analista', 2));
    await r401(assinar(FILHA, 'usr-analista', 'analista'));
    banco.atual.tabelas.usuarios = banco.atual.tabelas.usuarios.filter((u) => u.id !== 'usr-analista');
    await r401(tokenAnalista);
  });

  it('token da fase anterior (sem usuário) = 401', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const antigo = jwt.sign({ sub: 'uuid-pai', papel: 'pai', pai: null, purpose: 'session' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });
    expect((await chamar(handler, { body: { type: 'soPai' }, token: antigo })).status).toBe(401);
  });

  it('sempre Cache-Control: no-store', async () => {
    expect((await chamar(handler, { body: { type: 'publica' } })).headers['cache-control']).toBe('no-store');
  });
});
