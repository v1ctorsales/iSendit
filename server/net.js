/**
 * "/24" → "255.255.255.0". Fora de 0-32 devolve null.
 * Movido de api/sendFormData.js sem mudar o comportamento.
 */
export function cidrToMask(cidr) {
  const prefix = parseInt(String(cidr).replace('/', ''), 10);
  if (prefix < 0 || prefix > 32) return null;

  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return [(mask >>> 24) & 0xff, (mask >>> 16) & 0xff, (mask >>> 8) & 0xff, mask & 0xff].join('.');
}
