import { env } from './env.js';

// API HTTP do Resend (sem SDK: fetch nativo do Node). Remetente no domínio verificado (SPF/DKIM).
const RESEND_URL = 'https://api.resend.com/emails';
const RESEND_LOTE_URL = 'https://api.resend.com/emails/batch';
/** Máximo de e-mails por chamada da API de lote do Resend. */
export const MAX_LOTE = 100;
const TIMEOUT_MS = 10_000;
// O Resend só aceita letras, números, `_` e `-` nas tags.
const TAG_VALIDA = /^[A-Za-z0-9_-]+$/;

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const DECODIFICAR = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Escapa qualquer valor para interpolar em HTML. null/undefined viram ''. */
export function escapeHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

/** Texto plano simples a partir do HTML: blocos viram quebras de linha, tags somem, entidades básicas voltam. */
export function htmlParaTexto(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|div|li|tr|pre)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => DECODIFICAR[e])
    .split('\n')
    .map((linha) => linha.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** `victor@gmail.com` → `vi***@gmail.com`. Para logs: nunca logar o e-mail inteiro. */
export function mascararEmail(email) {
  const valor = String(email ?? '');
  const arroba = valor.lastIndexOf('@');
  if (arroba < 0) return '***';
  return `${valor.slice(0, Math.min(2, arroba))}***${valor.slice(arroba)}`;
}

/** Erro com `code` (e `status`, quando veio do HTTP) para os logs de quem chama. */
function erroDeEmail(message, code, status) {
  return Object.assign(new Error(message), { code, ...(status ? { status } : {}) });
}

/**
 * Envia o e-mail pelo Resend e espera o resultado (sem callback: seguro em serverless).
 * Sem `text`, gera um texto plano a partir do HTML. `replyTo` cai em `EMAIL_REPLY_TO`; `tipo` vira a tag `tipo`
 * no painel do Resend (só letras, números, `_` e `-`).
 *
 * @returns {Promise<{ id: string }>} o id do e-mail no Resend (para achar no painel, em Emails).
 * @throws {Error} sem `to`: 'Destinatário do e-mail ausente'. Os outros erros têm `code`:
 *   - `sem_configuracao`: falta `RESEND_API_KEY` ou `EMAIL_FROM` (a API nem é chamada);
 *   - o `name` do Resend (`validation_error`, `rate_limit_exceeded`, `daily_quota_exceeded`…) ou `http_<status>`,
 *     com `status` (HTTP) e `message` do Resend;
 *   - `timeout` (10 s) ou `rede`.
 */
export async function enviarEmail({ to, subject, html, text, replyTo, tipo }) {
  if (!to) throw new Error('Destinatário do e-mail ausente');
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw erroDeEmail('E-mail sem configuração (RESEND_API_KEY, EMAIL_FROM)', 'sem_configuracao');
  }

  const dados = await chamarResend(RESEND_URL, corpoDoEmail({ to, subject, html, text, replyTo, tipo }));
  return { id: dados?.id };
}

/** Corpo de um e-mail na API do Resend (um destinatário). */
function corpoDoEmail({ to, subject, html, text, replyTo, tipo }) {
  const corpo = {
    from: env.EMAIL_FROM,
    to: [to],
    subject,
    html,
    text: text ?? htmlParaTexto(html),
  };
  const responderPara = replyTo ?? env.EMAIL_REPLY_TO;
  if (responderPara) corpo.reply_to = responderPara;
  if (tipo && TAG_VALIDA.test(tipo)) corpo.tags = [{ name: 'tipo', value: tipo }];
  return corpo;
}

async function chamarResend(url, corpo) {
  let resposta;
  try {
    resposta = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw erroDeEmail(
      timeout ? 'Resend não respondeu em 10 s' : 'Falha de rede ao chamar o Resend',
      timeout ? 'timeout' : 'rede'
    );
  }

  // O corpo pode vir vazio ou não ser JSON.
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw erroDeEmail(
      dados?.message || `Resend respondeu ${resposta.status}`,
      dados?.name || `http_${resposta.status}`,
      resposta.status
    );
  }
  return dados;
}

/**
 * Vários e-mails, um por destinatário (ninguém vê o endereço do outro), pela API de lote do Resend
 * (`POST /emails/batch`, até 100 por chamada; acima disso, várias chamadas em sequência). Mesmos cuidados do
 * `enviarEmail`: nunca loga endereço; `tipo` vira a tag. Cada item: `{ to, subject, html, text?, replyTo?, tipo? }`.
 *
 * @returns {Promise<{ ids: string[] }>} os ids no Resend, na ordem.
 * @throws os mesmos erros do `enviarEmail` (a primeira chamada que falhar interrompe as seguintes).
 */
export async function enviarEmails(lista) {
  const itens = (lista ?? []).filter(Boolean);
  if (!itens.length) return { ids: [] };
  if (itens.some((i) => !i.to)) throw new Error('Destinatário do e-mail ausente');
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    throw erroDeEmail('E-mail sem configuração (RESEND_API_KEY, EMAIL_FROM)', 'sem_configuracao');
  }
  const ids = [];
  for (let i = 0; i < itens.length; i += MAX_LOTE) {
    const dados = await chamarResend(RESEND_LOTE_URL, itens.slice(i, i + MAX_LOTE).map(corpoDoEmail));
    for (const d of dados?.data ?? []) ids.push(d?.id);
  }
  return { ids };
}
