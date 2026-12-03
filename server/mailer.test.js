import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `env` simulado e mutável (o real é congelado no carregamento).
const { envFalso } = vi.hoisted(() => ({ envFalso: {} }));
vi.mock('./env.js', () => ({ env: envFalso, variaveisFaltando: [] }));

import { enviarEmail, htmlParaTexto, mascararEmail } from './mailer.js';

describe('mascararEmail', () => {
  it('mostra só o começo do usuário e o domínio', () => {
    expect(mascararEmail('victor@gmail.com')).toBe('vi***@gmail.com');
    expect(mascararEmail('a@pai')).toBe('a***@pai');
  });

  it('valores sem @ ou vazios não vazam nada', () => {
    expect(mascararEmail('semarroba')).toBe('***');
    expect(mascararEmail(undefined)).toBe('***');
  });
});

describe('htmlParaTexto', () => {
  it('tira as tags, volta as entidades e quebra as linhas nos blocos', () => {
    const html = '<h1>Título</h1><p>a &amp; b &lt;c&gt; &quot;d&quot;</p><a href="x">link</a><br>fim';
    expect(htmlParaTexto(html)).toBe('Título\na & b <c> "d"\nlink\nfim');
  });
});

/** Resposta falsa do fetch: corpo em texto (JSON ou não). */
const resposta = (status, corpo) =>
  new Response(corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status });

describe('enviarEmail (Resend)', () => {
  let fetchFalso;

  beforeEach(() => {
    for (const k of Object.keys(envFalso)) delete envFalso[k];
    Object.assign(envFalso, { RESEND_API_KEY: 're_teste', EMAIL_FROM: 'iSendIt <nao-responda@teste.local>' });
    // Nenhum teste faz requisição real: todo fetch passa por aqui.
    fetchFalso = vi.fn(async () => resposta(200, { id: 'email-123' }));
    vi.stubGlobal('fetch', fetchFalso);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const corpoEnviado = () => JSON.parse(fetchFalso.mock.calls[0][1].body);

  it('monta a chamada certa e devolve o id', async () => {
    const r = await enviarEmail({
      to: 'a@pai',
      subject: 'Assunto',
      html: '<p>Olá &amp; tchau</p>',
      tipo: 'reset_senha',
    });
    expect(r).toEqual({ id: 'email-123' });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, opcoes] = fetchFalso.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(opcoes.method).toBe('POST');
    expect(opcoes.headers).toMatchObject({ Authorization: 'Bearer re_teste', 'Content-Type': 'application/json' });
    expect(opcoes.signal).toBeInstanceOf(AbortSignal);
    expect(corpoEnviado()).toEqual({
      from: 'iSendIt <nao-responda@teste.local>',
      to: ['a@pai'],
      subject: 'Assunto',
      html: '<p>Olá &amp; tchau</p>',
      text: 'Olá & tchau',
      tags: [{ name: 'tipo', value: 'reset_senha' }],
    });
  });

  it('usa o text dado e só manda reply_to quando há valor', async () => {
    await enviarEmail({ to: 'a@pai', subject: 's', html: '<p>x</p>', text: 'texto próprio' });
    expect(corpoEnviado().text).toBe('texto próprio');
    expect(corpoEnviado()).not.toHaveProperty('reply_to');
    expect(corpoEnviado()).not.toHaveProperty('tags');

    envFalso.EMAIL_REPLY_TO = 'suporte@teste.local';
    fetchFalso.mockClear();
    await enviarEmail({ to: 'a@pai', subject: 's', html: '<p>x</p>' });
    expect(corpoEnviado().reply_to).toBe('suporte@teste.local');

    fetchFalso.mockClear();
    await enviarEmail({ to: 'a@pai', subject: 's', html: '<p>x</p>', replyTo: 'outro@teste.local' });
    expect(corpoEnviado().reply_to).toBe('outro@teste.local');
  });

  it('tipo com caractere inválido não vira tag', async () => {
    await enviarEmail({ to: 'a@pai', subject: 's', html: 'x', tipo: 'nova tarefa!' });
    expect(corpoEnviado()).not.toHaveProperty('tags');
  });

  it.each([
    [422, { statusCode: 422, name: 'validation_error', message: 'Invalid `to` field.' }],
    [403, { statusCode: 403, name: 'validation_error', message: 'The domain is not verified.' }],
    [429, { statusCode: 429, name: 'daily_quota_exceeded', message: 'Quota exceeded.' }],
  ])('erro %i com JSON vira Error com code, status e message do Resend', async (status, corpo) => {
    fetchFalso.mockResolvedValueOnce(resposta(status, corpo));
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({
      code: corpo.name,
      status,
      message: corpo.message,
    });
  });

  it('erro sem JSON (ou vazio) vira code http_<status>', async () => {
    fetchFalso.mockResolvedValueOnce(resposta(502, '<html>Bad Gateway</html>'));
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({
      code: 'http_502',
      status: 502,
    });
    fetchFalso.mockResolvedValueOnce(resposta(500));
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({
      code: 'http_500',
      status: 500,
    });
  });

  it('timeout e falha de rede têm code próprio', async () => {
    fetchFalso.mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({ code: 'timeout' });
    fetchFalso.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({ code: 'rede' });
  });

  it.each(['RESEND_API_KEY', 'EMAIL_FROM'])('sem %s lança sem_configuracao e não chama o fetch', async (nome) => {
    delete envFalso[nome];
    await expect(enviarEmail({ to: 'a@pai', subject: 's', html: 'x' })).rejects.toMatchObject({
      code: 'sem_configuracao',
    });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('sem destinatário lança antes de tudo', async () => {
    await expect(enviarEmail({ subject: 's', html: 'x' })).rejects.toThrow('Destinatário do e-mail ausente');
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});
