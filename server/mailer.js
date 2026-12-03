import nodemailer from 'nodemailer';
import { env } from './env.js';

// Transporter no escopo do módulo: reaproveitado entre invocações quentes.
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: env.EMAIL, pass: env.EMAIL_PW },
});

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

/**
 * Envia o e-mail e espera o resultado (sem callback: seguro em serverless).
 * Sem `text`, gera um texto plano a partir do HTML. Devolve o `info` do nodemailer (messageId, accepted, rejected, response).
 */
export async function enviarEmail({ to, subject, html, text }) {
  if (!to) throw new Error('Destinatário do e-mail ausente');
  return transporter.sendMail({
    from: { name: 'iSendIt', address: env.EMAIL },
    to,
    subject,
    html,
    text: text ?? htmlParaTexto(html),
  });
}
