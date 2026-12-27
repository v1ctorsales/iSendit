/*
 * O que se lê dos headers da requisição (a Vercel preenche): IP, país e um resumo do navegador. Funções puras.
 * O IP só serve para o HMAC dos limites (server/tentativas.js, cadastro): nunca é gravado nem logado.
 */

const primeiro = (valor) => (Array.isArray(valor) ? valor[0] : valor);

/** Primeiro IP de `x-forwarded-for` (a Vercel preenche) ou `x-real-ip`; formato estranho ou ausente = null. */
export function ipDaRequisicao(req) {
  const h = req?.headers ?? {};
  const bruto = [h['x-forwarded-for'], h['x-real-ip']].map(primeiro).find(Boolean);
  const ip = String(bruto ?? '')
    .split(',')[0]
    .trim();
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

/** Duas letras maiúsculas (ex.: 'BR', 'US'); qualquer outra coisa, ou header ausente, = null. */
export function paisDoHeader(valor) {
  const pais = primeiro(valor);
  return typeof pais === 'string' && /^[A-Z]{2}$/.test(pais) ? pais : null;
}

/** País do visitante (`x-vercel-ip-country`) ou null. */
export const paisDaRequisicao = (req) => paisDoHeader(req?.headers?.['x-vercel-ip-country']);

// A ordem importa: Edge e Opera também dizem "Chrome"; Chrome também diz "Safari".
const NAVEGADORES = [
  ['Edge', /\b(Edg|EdgA|EdgiOS|Edge)\//],
  ['Opera', /\b(OPR|OPiOS|OPT|Opera)\b/],
  ['Firefox', /\b(Firefox|FxiOS)\//],
  ['Chrome', /\b(Chrome|CriOS)\//],
  ['Safari', /\bSafari\//],
];
// iPhone e iPad dizem "like Mac OS X"; Android também diz "Linux".
const SISTEMAS = [
  ['iPhone', /\biPhone\b/],
  ['iPad', /\biPad\b/],
  ['Android', /\bAndroid\b/],
  ['Windows', /\bWindows\b/],
  ['macOS', /\bMacintosh\b/],
  ['Linux', /\bLinux\b/],
];

/** `user-agent` → 'Chrome · Windows'. O que não reconhecer fica de fora; nada reconhecido = null. */
export function resumoDoNavegador(userAgent) {
  const ua = String(primeiro(userAgent) ?? '');
  const achar = (lista) => lista.find(([, regex]) => regex.test(ua))?.[0];
  return [achar(NAVEGADORES), achar(SISTEMAS)].filter(Boolean).join(' · ') || null;
}

export const navegadorDaRequisicao = (req) => resumoDoNavegador(req?.headers?.['user-agent']);
