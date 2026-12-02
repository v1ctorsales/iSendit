import { randomUUID } from 'node:crypto';
import { verificarSessao } from './auth.js';
import { variaveisFaltando } from './env.js';

/** Erro esperado: vira `{ message, code }` com o status, sem log de erro. */
export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function enviar(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

/** Lê o body já parseado pela Vercel (req.body), aceitando também string/Buffer. */
function lerCorpo(req) {
  let corpo;
  try {
    corpo = req.body; // na Vercel é um getter que lança se o JSON for inválido
  } catch {
    throw new HttpError(400, 'O corpo da requisição não é um JSON válido.', 'json_invalido');
  }
  if (typeof corpo === 'string' || Buffer.isBuffer(corpo)) {
    try {
      corpo = JSON.parse(corpo.toString());
    } catch {
      throw new HttpError(400, 'O corpo da requisição não é um JSON válido.', 'json_invalido');
    }
  }
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new HttpError(400, 'O corpo da requisição deve ser um objeto JSON.', 'json_invalido');
  }
  return corpo;
}

function lerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || '';
  const [esquema, token] = String(header).split(' ');
  return esquema === 'Bearer' && token ? token : null;
}

/**
 * Cria o handler de uma função da Vercel com várias ações escolhidas por `type` no body.
 *
 * Ação: `{ auth = true, papeis, schema, run }`
 * - `auth`: exige `Authorization: Bearer <token de sessão>` (401 se faltar, expirar ou for inválido).
 * - `papeis`: `['pai']`, `['filha']` ou os dois (403 se o papel da sessão não estiver na lista).
 * - `schema`: zod; só os campos validados chegam em `input` (o resto, como uuid/empresa, é descartado).
 * - `run({ input, sessao, req, res })`: o retorno vira JSON 200.
 */
export function defineEndpoint({ actions }) {
  return async function handler(req, res) {
    const requestId = randomUUID().slice(0, 8);
    let type = '(sem type)';
    res.setHeader('Cache-Control', 'no-store');

    try {
      if (variaveisFaltando.length) {
        throw new HttpError(500, 'Servidor sem configuração. Avise o administrador.', 'configuracao');
      }

      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new HttpError(405, 'Método não permitido', 'metodo');
      }

      const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
      if (!contentType.startsWith('application/json')) {
        throw new HttpError(415, 'Envie o corpo como application/json.', 'content_type');
      }

      const corpo = lerCorpo(req);
      type = typeof corpo.type === 'string' ? corpo.type : '(sem type)';
      const acao = Object.hasOwn(actions, type) ? actions[type] : null;
      if (!acao) throw new HttpError(400, 'Ação desconhecida', 'acao_desconhecida');

      let sessao = null;
      if (acao.auth !== false) {
        const token = lerToken(req);
        if (!token) throw new HttpError(401, 'Faça login para continuar.', 'sem_token');
        sessao = verificarSessao(token);
        if (!sessao) throw new HttpError(401, 'Sua sessão expirou. Entre novamente.', 'sessao_invalida');
        if (acao.papeis && !acao.papeis.includes(sessao.papel)) {
          throw new HttpError(403, 'Você não tem permissão para esta ação.', 'papel');
        }
      }

      let input = {};
      if (acao.schema) {
        const { type: _ignorado, ...dados } = corpo;
        const resultado = acao.schema.safeParse(dados);
        if (!resultado.success) {
          throw new HttpError(400, resultado.error.issues[0]?.message || 'Dados inválidos.', 'validacao');
        }
        input = resultado.data;
      }

      const resultado = await acao.run({ input, sessao, req, res });
      if (!res.writableEnded) enviar(res, 200, resultado ?? {});
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof HttpError) {
        const corpo = { message: err.message };
        if (err.code) corpo.code = err.code;
        return enviar(res, err.status, corpo);
      }
      // Sem dados sensíveis: só o type, o id e o nome/mensagem interna do erro.
      console.error(`[api] ${type} falhou (req ${requestId}): ${err?.name || 'Error'}: ${err?.message || ''}`);
      enviar(res, 500, { message: 'Erro interno', code: 'interno', requestId });
    }
  };
}
