// Dados do site público. Textos institucionais e contatos ficam aqui, fora dos componentes.
import { CONTATOS } from './contatos';

/**
 * Domínio de produção (sem barra no fim), usado em canonical, Open Graph, sitemap e robots.
 * PLACEHOLDER: confirmar o domínio definitivo. Se mudar, atualize também
 * `public/sitemap.xml`, `public/robots.txt` e as meta tags de `index.html` (lidos sem JS).
 */
export const SITE_URL = 'https://isendit.com.br';

export const SITE = {
  nome: 'iSendIt',
  slogan: 'Pedidos de regra de firewall que já chegam com o script pronto.',
  descricao:
    'O iSendIt organiza pedidos de mudança em firewall FortiGate entre quem pede e quem administra: a filha pede com interfaces e objetos reais, a Pai recebe o script FortiOS pronto e acompanha o status.',
  avisoFortinet: 'iSendIt não é afiliado à Fortinet, Inc. FortiGate, FortiOS e Fortinet são marcas da Fortinet, Inc.',
};

/** WhatsApp comercial (só dígitos, com DDI). */
export const WHATSAPP_NUMERO = '553191173876';

/** E-mail para contato comercial: por ora, o contato "Administrativo" de contatos.js. */
export const EMAIL_COMERCIAL = CONTATOS.find((c) => c.area === 'Administrativo')?.email ?? CONTATOS[0].email;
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

/** Navegação pública (cabeçalho e rodapé). */
export const NAV_PUBLICA = [
  { to: '/como-funciona', label: 'Como funciona' },
  { to: '/precos', label: 'Preços' },
  { to: '/contato', label: 'Contato' },
];

/** Interesses do formulário de contato (valor da query string ?interesse=). */
export const INTERESSES = [
  { value: 'teste-pro', label: 'Teste do Pro' },
  { value: 'enterprise', label: 'Enterprise' },
  { value: 'duvida', label: 'Dúvida' },
];

export { CONTATOS };
