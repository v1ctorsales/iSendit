/**
 * Validação de endereços, MACs e portas usada nos formulários. O servidor valida de novo (server/net.js e o schema de
 * createObjeto); os testes conferem que as regras de MAC e porta são as mesmas.
 */

const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`^${OCTET}(?:\\.${OCTET}){3}$`);

/** true para um IPv4 em notação decimal com pontos (ex.: 10.0.0.1). Sem zeros à esquerda. */
export function isIPv4(value) {
  return typeof value === 'string' && IPV4_RE.test(value.trim());
}

/** true para um prefixo de máscara de 0 a 32 (número ou string, com ou sem "/"). */
export function isPrefix(value) {
  const text = String(value ?? '')
    .trim()
    .replace(/^\//, '');
  if (!/^\d{1,2}$/.test(text)) return false;
  const n = Number(text);
  return n >= 0 && n <= 32;
}

/**
 * Lê "10.0.0.0/24" ou "10.0.0.1".
 * Retorna { ip, prefix } (prefix = número ou null quando não veio CIDR) ou null se inválido.
 */
export function parseCidr(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  const parts = text.split('/');
  if (parts.length > 2) return null;
  const [ip, prefix] = parts;
  if (!isIPv4(ip)) return null;
  if (parts.length === 1) return { ip, prefix: null };
  if (!isPrefix(prefix)) return null;
  return { ip, prefix: Number(prefix) };
}

/** 24 → "255.255.255.0". null fora de 0–32. */
export function prefixToMask(prefix) {
  const n = Number(prefix);
  if (!Number.isInteger(n) || n < 0 || n > 32) return null;
  const bits = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0;
  return [24, 16, 8, 0].map((shift) => (bits >>> shift) & 255).join('.');
}

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

/**
 * Hostname/FQDN: rótulos de 1 a 63 caracteres (letras, dígitos e hífen, sem hífen nas pontas),
 * total até 253, curinga "*." permitido só no início.
 */
export function isFqdn(value) {
  if (typeof value !== 'string') return false;
  let text = value.trim();
  if (!text) return false;
  if (text.startsWith('*.')) text = text.slice(2);
  if (!text || text.length > 253) return false;
  return text.split('.').every((label) => LABEL_RE.test(label));
}

/**
 * MAC → `aa:bb:cc:dd:ee:ff` (minúsculas, com `:`) ou null. Aceita `:` ou `-` (o mesmo em todo o endereço). Espelha
 * `normalizarMac` de server/net.js (o servidor confere de novo).
 */
export function normalizarMac(value) {
  const text = String(value ?? '').trim();
  if (!/^[0-9a-f]{2}([:-])[0-9a-f]{2}(\1[0-9a-f]{2}){4}$/i.test(text)) return null;
  return text.toLowerCase().replace(/-/g, ':');
}

/** Porta ou faixa (`443`, `1000-2000`) válida? `min` = 1 no destino, 0 na origem; até 65535; início ≤ fim. */
export function isFaixaDePorta(value, { min = 1 } = {}) {
  const r = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(String(value ?? '').trim());
  if (!r) return false;
  const inicio = Number(r[1]);
  const fim = r[2] === undefined ? inicio : Number(r[2]);
  return inicio >= min && fim <= 65535 && inicio <= fim;
}

/** "443 8443, 9000-9100" → ['443', '8443', '9000-9100'] (espaço, vírgula ou ponto e vírgula separam). */
export function separarPortas(value) {
  return String(value ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean);
}

/** Número de 0 a 255 (tipo ICMP, número do protocolo IP). */
export const isByte = (value) => /^\d{1,3}$/.test(String(value ?? '').trim()) && Number(value) <= 255;
