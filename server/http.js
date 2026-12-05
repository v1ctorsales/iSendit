import { randomUUID } from 'node:crypto';
import { verificarSessao } from './auth.js';
import { variaveisFaltando } from './env.js';
import { ehChave, idiomaDaRequisicao, msg, traduzir } from './i18n.js';
import { exigirContaAtiva } from './conta.js';
import { carregarSessao } from './sessao.js';

/** Perfis que podem uma ação quando ela não diz (seguro por omissão: só admin). */
export const PERFIS_PADRAO = Object.freeze(['admin']);

/**
 * Perfis aceitos pela ação para um papel. `perfis` é uma lista (vale para os dois papéis) ou um objeto por papel
 * (`{ pai: ['admin', 'analista'], filha: ['admin'] }`; papel ausente no objeto = o padrão, só admin).
 */
export function perfisDaAcao(acao, papel) {
  const perfis = acao?.perfis;
  if (Array.isArray(perfis)) return perfis;
  if (perfis && typeof perfis === 'object') return perfis[papel] ?? PERFIS_PADRAO;
  return PERFIS_PADRAO;
}

/**
 * Erro esperado: vira `{ message, code }` com o status, sem log de erro.
 * `mensagem` é uma chave de server/i18n.js (traduzida no idioma da requisição, com `vars`) ou um texto pronto.
 * `message` guarda o texto em pt-BR (logs e testes). `dados`: campos extras na resposta (ex.: `{ segundos }` do 429).
 */
export class HttpError extends Error {
  constructor(status, mensagem, code, vars, dados) {
    const chave = ehChave(mensagem) ? mensagem : null;
    super(chave ? msg('pt-BR', chave, vars) : mensagem);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.chave = chave;
    this.vars = vars;
    this.dados = dados;
  }

  /** Texto no idioma da requisição. */
  traduzida(idioma) {
    return this.chave ? msg(idioma, this.chave, this.vars) : this.message;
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
    throw new HttpError(400, 'http.jsonInvalido', 'json_invalido');
  }
  if (typeof corpo === 'string' || Buffer.isBuffer(corpo)) {
    try {
      corpo = JSON.parse(corpo.toString());
    } catch {
      throw new HttpError(400, 'http.jsonInvalido', 'json_invalido');
    }
  }
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    throw new HttpError(400, 'http.jsonObjeto', 'json_invalido');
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
 * Ação: `{ auth = true, papeis, perfis = ['admin'], contaInativa = false, schema, run }`
 * - `auth`: exige `Authorization: Bearer <token de sessão>` (401 se faltar, expirar ou for inválido). O usuário é
 *   carregado do banco a cada requisição (server/sessao.js): removido, senha trocada ou convite pendente = 401.
 * - `papeis`: `['pai']`, `['filha']` ou os dois (403 `papel` se o papel da sessão não estiver na lista).
 * - `perfis`: `['admin']` (padrão) ou `['admin', 'analista']` (403 `perfil` se o perfil do usuário não estiver), ou um
 *   objeto por papel (`{ pai: ['admin', 'analista'], filha: ['admin'] }`, ver `perfisDaAcao`).
 * - `contaInativa`: `true` = funciona com a conta da Administradora expirada (013: `me`, preferências, os próprios
 *   dados e a senha). Sem ela, conta expirada = 403 `conta_inativa` com `motivo` (server/conta.js).
 * - `schema`: zod; só os campos validados chegam em `input` (o resto, como uuid/empresa, é descartado).
 * - `run({ input, sessao, req, res, idioma, t })`: o retorno vira JSON 200. `idioma` vem do header
 *   `X-Idioma` (`pt-BR` | `en`, qualquer outro = pt-BR); `t(chave, vars)` = `msg(idioma, chave, vars)`.
 * - Mensagens de erro (HttpError com chave e marcadores `m()` dos schemas) saem no idioma da requisição.
 */
export function defineEndpoint({ actions }) {
  return async function handler(req, res) {
    const requestId = randomUUID().slice(0, 8);
    let type = '(sem type)';
    const idioma = idiomaDaRequisicao(req);
    const t = (chave, vars) => msg(idioma, chave, vars);
    res.setHeader('Cache-Control', 'no-store');

    try {
      if (variaveisFaltando.length) {
        throw new HttpError(500, 'http.configuracao', 'configuracao');
      }

      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        throw new HttpError(405, 'http.metodo', 'metodo');
      }

      const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
      if (!contentType.startsWith('application/json')) {
        throw new HttpError(415, 'http.contentType', 'content_type');
      }

      const corpo = lerCorpo(req);
      type = typeof corpo.type === 'string' ? corpo.type : '(sem type)';
      const acao = Object.hasOwn(actions, type) ? actions[type] : null;
      if (!acao) throw new HttpError(400, 'http.acaoDesconhecida', 'acao_desconhecida');

      let sessao = null;
      if (acao.auth !== false) {
        const token = lerToken(req);
        if (!token) throw new HttpError(401, 'http.semToken', 'sem_token');
        const doToken = verificarSessao(token);
        if (!doToken) throw new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
        sessao = await carregarSessao(doToken);
        if (acao.papeis && !acao.papeis.includes(sessao.papel)) {
          throw new HttpError(403, 'http.papel', 'papel');
        }
        if (!perfisDaAcao(acao, sessao.papel).includes(sessao.perfil)) {
          throw new HttpError(403, 'http.perfil', 'perfil');
        }
        exigirContaAtiva(sessao, acao);
      }

      let input = {};
      if (acao.schema) {
        const { type: _ignorado, ...dados } = corpo;
        const resultado = acao.schema.safeParse(dados);
        if (!resultado.success) {
          const primeira = resultado.error.issues[0]?.message;
          throw new HttpError(400, primeira ? traduzir(idioma, primeira) : 'http.dadosInvalidos', 'validacao');
        }
        input = resultado.data;
      }

      const resultado = await acao.run({ input, sessao, req, res, idioma, t });
      if (!res.writableEnded) enviar(res, 200, resultado ?? {});
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof HttpError) {
        const corpo = { message: err.traduzida(idioma) };
        if (err.code) corpo.code = err.code;
        if (err.dados) Object.assign(corpo, err.dados);
        return enviar(res, err.status, corpo);
      }
      // Sem dados sensíveis: só o type, o id e o nome/mensagem interna do erro.
      console.error(`[api] ${type} falhou (req ${requestId}): ${err?.name || 'Error'}: ${err?.message || ''}`);
      enviar(res, 500, { message: t('http.interno'), code: 'interno', requestId });
    }
  };
}
