import nodemailer from 'nodemailer';
import { env } from './env.js';

// Transporter no escopo do módulo: reaproveitado entre invocações quentes.
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: env.EMAIL, pass: env.EMAIL_PW },
});

const ENTIDADES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa qualquer valor para interpolar em HTML. null/undefined viram ''. */
export function escapeHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

/** Envia o e-mail e espera o resultado (sem callback: seguro em serverless). */
export async function enviarEmail({ to, subject, html }) {
  if (!to) throw new Error('Destinatário do e-mail ausente');
  await transporter.sendMail({ from: env.EMAIL, to, subject, html });
}
