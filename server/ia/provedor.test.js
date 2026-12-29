/* Provedores de IA com o fetch falso (o SDK da Anthropic também passa por ele). Nenhuma chamada sai daqui. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { esquemaJson, TEMPO_LIMITE_MS } from './comum.js';

const CHAVE = 'chave-secreta-123';
const MENSAGEM = 'libera o SEGREDO-DO-CLIENTE para a internet';
const RESPOSTA = { nome: 'RESPOSTA-DA-IA', itens: ['a'] };
const ESQUEMA = z.object({ nome: z.string().max(20), itens: z.array(z.string().max(5)).max(3) });
const PEDIDO = { sistema: 'instruções', mensagem: MENSAGEM, esquema: ESQUEMA, nomeEsquema: 'pedido' };

const json = (corpo, { status = 200, headers = {} } = {}) =>
  new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const CASOS = {
  groq: {
    config: { IA_PROVEDOR: 'groq', GROQ_API_KEY: CHAVE },
    ok: (texto, motivo = 'stop') =>
      json({
        choices: [{ finish_reason: motivo, message: { content: texto } }],
        usage: { prompt_tokens: 11, completion_tokens: 7 },
      }),
    cortada: 'length',
  },
  gemini: {
    config: { IA_PROVEDOR: 'gemini', GEMINI_API_KEY: CHAVE, GEMINI_FATURAMENTO_ATIVO: 'sim' },
    ok: (texto, motivo = 'STOP') =>
      json({
        candidates: [
          { finishReason: motivo, content: { parts: [{ text: 'pensando', thought: true }, { text: texto }] } },
        ],
        usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 5, thoughtsTokenCount: 2 },
      }),
    cortada: 'MAX_TOKENS',
    recusa: 'SAFETY',
  },
  anthropic: {
    config: { IA_PROVEDOR: 'anthropic', ANTHROPIC_API_KEY: CHAVE },
    ok: (texto, motivo = 'end_turn') =>
      json({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'm',
        content: [{ type: 'text', text: texto }],
        stop_reason: motivo,
        usage: { input_tokens: 11, output_tokens: 7 },
      }),
    cortada: 'max_tokens',
    recusa: 'refusal',
  },
};

let chamadas;
let respostas;
let console_;
let mod;

// O primeiro import do SDK é lento: fora do tempo limite dos testes.
beforeAll(async () => {
  await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/zod')]);
}, 30_000);

beforeEach(async () => {
  chamadas = [];
  respostas = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const headers = Object.fromEntries(new Headers(init.headers));
      chamadas.push({ url: String(url), headers, corpo: JSON.parse(init.body) });
      const r = respostas.shift();
      if (r === 'rede') throw new TypeError('fetch failed');
      if (r === 'pendura') {
        return new Promise((_, rejeitar) =>
          init.signal.addEventListener('abort', () => rejeitar(new DOMException('aborted', 'AbortError')))
        );
      }
      return r;
    })
  );
  console_ = ['log', 'info', 'debug', 'warn', 'error'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
  vi.resetModules();
  mod = await import('./provedor.js');
});

const logado = () => JSON.stringify(console_.flatMap((s) => s.mock.calls));

afterEach(() => {
  // Varredura de todos os testes: nem a chave, nem o pedido, nem a resposta aparecem no console.
  const tudo = logado();
  for (const proibido of [CHAVE, 'SEGREDO-DO-CLIENTE', 'RESPOSTA-DA-IA']) expect(tudo).not.toContain(proibido);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const erroDe = async (config, lista) => {
  respostas = lista;
  const err = await mod.interpretar(PEDIDO, config).then(
    () => null,
    (e) => e
  );
  expect(err).toBeInstanceOf(mod.ErroDeIa);
  expect(JSON.stringify({ ...err, m: err.message })).not.toMatch(/chave-secreta|SEGREDO|RESPOSTA/);
  return err;
};

describe.each(Object.entries(CASOS))('%s', (id, { config, ok, cortada, recusa }) => {
  const bom = () => ok(JSON.stringify(RESPOSTA));

  it('sucesso: dados conferidos e tokens', async () => {
    respostas = [bom()];
    expect(await mod.interpretar(PEDIDO, config)).toEqual({ dados: RESPOSTA, tokensEntrada: 11, tokensSaida: 7 });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).not.toContain(CHAVE);
    expect(JSON.stringify(chamadas[0].corpo)).not.toContain(CHAVE);
    expect(Object.values(chamadas[0].headers).join()).toContain(CHAVE);
  });

  it('401 e 403 = configuracao, sem repetir', async () => {
    for (const status of [401, 403]) {
      chamadas.length = 0;
      const erro = await erroDe(config, [json({ error: { message: MENSAGEM } }, { status })]);
      expect(erro).toMatchObject({ motivo: 'configuracao', status });
      expect(chamadas).toHaveLength(1);
    }
  });

  it('429 = cota, com e sem retry-after, sem repetir', async () => {
    const com = await erroDe(config, [json({ error: {} }, { status: 429, headers: { 'retry-after': '12' } })]);
    expect(com).toMatchObject({ motivo: 'cota', segundos: 12 });
    const sem = await erroDe(config, [json({ error: {} }, { status: 429 })]);
    expect(sem.motivo).toBe('cota');
    expect(sem.segundos).toBeUndefined();
    expect(chamadas).toHaveLength(2);
  });

  it('500 ou rede: tenta mais uma vez e só uma', async () => {
    respostas = [json({ error: {} }, { status: 500 }), bom()];
    expect((await mod.interpretar(PEDIDO, config)).dados).toEqual(RESPOSTA);
    respostas = ['rede', bom()];
    expect((await mod.interpretar(PEDIDO, config)).dados).toEqual(RESPOSTA);
    chamadas.length = 0;
    const erro = await erroDe(config, [json({}, { status: 503 }), json({}, { status: 503 }), bom()]);
    expect(erro.motivo).toBe('indisponivel');
    expect(chamadas).toHaveLength(2);
  });

  it('tempo esgotado = indisponivel depois de duas tentativas', async () => {
    // Carrega o SDK antes de trocar o relógio.
    respostas = [bom()];
    await mod.interpretar(PEDIDO, config);
    chamadas.length = 0;
    vi.useFakeTimers();
    const espera = erroDe(config, ['pendura', 'pendura']);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS + 10);
    await vi.advanceTimersByTimeAsync(TEMPO_LIMITE_MS + 10);
    expect((await espera).motivo).toBe('indisponivel');
    expect(chamadas).toHaveLength(2);
  });

  it('resposta cortada, que não é JSON, fora do esquema ou acima dos tamanhos = invalida', async () => {
    for (const r of [
      ok('{"nome":"RESPOSTA-DA-IA', cortada),
      ok(JSON.stringify(RESPOSTA), cortada),
      ok('RESPOSTA-DA-IA'),
      ok('{"nome":"RESPOSTA-DA-IA"}'),
      ok(JSON.stringify({ ...RESPOSTA, nome: 'RESPOSTA-DA-IA'.repeat(3) })),
      json({}),
    ]) {
      expect((await erroDe(config, [r])).motivo).toBe('invalida');
    }
  });

  it.runIf(recusa)('recusa = recusada, mesmo com texto pela metade', async () => {
    expect((await erroDe(config, [ok('{"nome":', recusa)])).motivo).toBe('recusada');
  });

  it('o log do erro tem só motivo, status, provedor, modelo e duração', async () => {
    await erroDe(config, [json({ error: { message: MENSAGEM } }, { status: 401 })]);
    expect(logado()).toMatch(
      new RegExp(`\\[ia\\] configuracao status=401 provedor=${id} modelo=[\\w./-]+ duracao=\\d+ms`)
    );
  });
});

describe('o corpo de cada provedor', () => {
  const corpoDe = async (id) => {
    respostas = [CASOS[id].ok(JSON.stringify(RESPOSTA))];
    await mod.interpretar(PEDIDO, CASOS[id].config);
    return chamadas[0];
  };

  it('groq', async () => {
    const { url, corpo } = await corpoDe('groq');
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(corpo).toMatchObject({
      model: 'openai/gpt-oss-120b',
      reasoning_effort: 'low',
      include_reasoning: false,
      max_completion_tokens: 2000,
      response_format: { type: 'json_schema', json_schema: { name: 'pedido', strict: true } },
    });
    expect(corpo).not.toHaveProperty('stream');
    expect(corpo.response_format.json_schema.schema).toEqual({
      type: 'object',
      properties: { nome: { type: 'string' }, itens: { type: 'array', items: { type: 'string' } } },
      required: ['nome', 'itens'],
      additionalProperties: false,
    });
  });

  it('groq: 400 json_validate_failed é a resposta do modelo, não a configuração', async () => {
    const r = json({ error: { code: 'json_validate_failed', failed_generation: 'RESPOSTA-DA-IA' } }, { status: 400 });
    expect((await erroDe(CASOS.groq.config, [r])).motivo).toBe('invalida');
  });

  it('gemini', async () => {
    const { url, headers, corpo } = await corpoDe('gemini');
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(headers['x-goog-api-key']).toBe(CHAVE);
    expect(corpo.generationConfig).toMatchObject({
      responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: { type: 'object' } } },
      thinkingConfig: { thinkingLevel: 'MINIMAL' },
      maxOutputTokens: 2000,
    });
  });

  it('gemini: pedido bloqueado = recusada; segundos da cota no corpo', async () => {
    const { config } = CASOS.gemini;
    expect((await erroDe(config, [json({ promptFeedback: { blockReason: 'SAFETY' } })])).motivo).toBe('recusada');
    const cota = json({ error: { details: [{ retryDelay: '33.2s' }] } }, { status: 429 });
    expect((await erroDe(config, [cota])).segundos).toBe(34);
  });

  it('anthropic', async () => {
    const { headers, corpo } = await corpoDe('anthropic');
    // O SDK manda a chave como Bearer.
    expect(headers.authorization).toBe(`Bearer ${CHAVE}`);
    expect(corpo).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: 2000,
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    });
    for (const k of ['temperature', 'top_p', 'thinking']) expect(corpo).not.toHaveProperty(k);
    expect(corpo.messages).toEqual([{ role: 'user', content: MENSAGEM }]);
  });

  it('IA_MODELO troca o modelo', async () => {
    respostas = [CASOS.groq.ok(JSON.stringify(RESPOSTA))];
    await mod.interpretar(PEDIDO, { ...CASOS.groq.config, IA_MODELO: 'outro' });
    expect(chamadas[0].corpo.model).toBe('outro');
  });
});

describe('esquemaJson', () => {
  it('tira os limites de tamanho, mas não um campo com o mesmo nome', () => {
    const s = esquemaJson(z.object({ format: z.string().max(3), pattern: z.enum(['a', 'b']) }));
    expect(s.properties).toEqual({ format: { type: 'string' }, pattern: { type: 'string', enum: ['a', 'b'] } });
    expect(s.required).toEqual(['format', 'pattern']);
  });
});

describe('provedorAtivo', () => {
  it('cada provedor configurado', () => {
    expect(mod.provedorAtivo(CASOS.groq.config)).toEqual({
      id: 'groq',
      nome: 'Groq',
      modelo: 'openai/gpt-oss-120b',
      limiteDia: 60,
    });
    expect(mod.provedorAtivo(CASOS.gemini.config)).toMatchObject({ id: 'gemini', nome: 'Google (Gemini)' });
    expect(mod.provedorAtivo(CASOS.anthropic.config)).toMatchObject({ id: 'anthropic', nome: 'Anthropic' });
  });

  it.each([
    ['sem IA_PROVEDOR', { GROQ_API_KEY: CHAVE }, 'IA_PROVEDOR'],
    ['desconhecido', { IA_PROVEDOR: 'openai', GROQ_API_KEY: CHAVE }, 'IA_PROVEDOR'],
    ['nome de Object.prototype', { IA_PROVEDOR: 'constructor' }, 'IA_PROVEDOR'],
    ['sem a chave do escolhido', { IA_PROVEDOR: 'groq', GEMINI_API_KEY: CHAVE }, 'GROQ_API_KEY'],
    ['gemini sem confirmação', { IA_PROVEDOR: 'gemini', GEMINI_API_KEY: CHAVE }, 'GEMINI_FATURAMENTO_ATIVO'],
    [
      'gemini com confirmação errada',
      { IA_PROVEDOR: 'gemini', GEMINI_API_KEY: CHAVE, GEMINI_FATURAMENTO_ATIVO: 'nao' },
      'GEMINI_FATURAMENTO_ATIVO',
    ],
  ])('%s: null, com um aviso só no log', async (_nome, config, variavel) => {
    expect(mod.provedorAtivo(config)).toBeNull();
    expect(mod.provedorAtivo(config)).toBeNull();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(logado()).toContain(variavel);
    await expect(mod.interpretar(PEDIDO, config)).rejects.toMatchObject({ motivo: 'configuracao' });
    expect(chamadas).toHaveLength(0);
  });
});
