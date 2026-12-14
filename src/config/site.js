// Dados do site público (domínio, contatos, navegação). Os textos (slogan, descrição, aviso da Fortinet,
// rótulos) estão nos dicionários: src/i18n/dicionarios/<idioma>/comum.js e site.js.
import { CONTATOS } from './contatos';

/**
 * Domínio de produção (sem barra no fim), usado em canonical, Open Graph, sitemap e robots.
 * PLACEHOLDER: confirmar o domínio definitivo. Se mudar, atualize também
 * `public/sitemap.xml`, `public/robots.txt` e as meta tags de `index.html` (lidos sem JS).
 */
export const SITE_URL = 'https://isendit.com.br';

export const SITE = {
  nome: 'iSendIt',
};

/** WhatsApp comercial (só dígitos, com DDI). */
export const WHATSAPP_NUMERO = '553191173876';

/** E-mail para contato comercial: por ora, o contato "Administrativo" de contatos.js. */
export const EMAIL_COMERCIAL = CONTATOS.find((c) => c.chave === 'administrativo')?.email ?? CONTATOS[0].email;
export const EMAIL_SUPORTE = CONTATOS.find((c) => c.area === 'Suporte')?.email ?? CONTATOS[0].email;

export const whatsappUrl = (mensagem = '') =>
  `https://wa.me/${WHATSAPP_NUMERO}${mensagem ? `?text=${encodeURIComponent(mensagem)}` : ''}`;

export const mailtoUrl = (email, { assunto = '', corpo = '' } = {}) => {
  const params = new URLSearchParams();
  if (assunto) params.set('subject', assunto);
  if (corpo) params.set('body', corpo);
  // URLSearchParams usa "+" para espaço; mailto precisa de %20.
  const qs = params.toString().replace(/\+/g, '%20');
  return `mailto:${email}${qs ? `?${qs}` : ''}`;
};

/** Redes sociais. Vazio = não existe ainda e não é exibido. */
export const REDES = [
  { id: 'linkedin', nome: 'LinkedIn', url: '' },
  { id: 'instagram', nome: 'Instagram', url: '' },
  { id: 'youtube', nome: 'YouTube', url: '' },
].filter((r) => r.url);

/** Navegação pública (cabeçalho e rodapé). Rótulo: `site.nav.<chave>`. */
export const NAV_PUBLICA = [
  { to: '/como-funciona', chave: 'comoFunciona' },
  { to: '/precos', chave: 'precos' },
  { to: '/contato', chave: 'contato' },
];

/** Interesses do formulário de contato (valor da query string ?interesse=). Rótulo: `site.contato.interesses.<valor>`. */
export const INTERESSES = ['teste-pro', 'enterprise', 'duvida', 'assinar'];

/** Cadastro de Administradora pelo site com o teste do Pro (migration 013): o destino de todo CTA "teste grátis". */
export const ROTA_CADASTRO = '/cadastro';

export { CONTATOS };
