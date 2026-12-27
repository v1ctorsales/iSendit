/**
 * "/24" → "255.255.255.0". Fora de 0-32 devolve null.
 * `/0` → "0.0.0.0" (T2): `<< 32` em JavaScript não desloca nada e dava 255.255.255.255.
 */
export function cidrToMask(cidr) {
  const prefix = parseInt(String(cidr).replace('/', ''), 10);
  if (prefix < 0 || prefix > 32) return null;

  if (prefix === 0) return '0.0.0.0';
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return [(mask >>> 24) & 0xff, (mask >>> 16) & 0xff, (mask >>> 8) & 0xff, mask & 0xff].join('.');
}

/**
 * Endereço MAC → `aa:bb:cc:dd:ee:ff` (minúsculas, com `:`), ou null se não for um MAC. Aceita `:` ou `-` como separador
 * (o mesmo em todo o endereço): `AA-BB-CC-DD-EE-FF` vira `aa:bb:cc:dd:ee:ff`.
 */
export function normalizarMac(valor) {
  const texto = String(valor ?? '').trim();
  if (!/^[0-9a-f]{2}([:-])[0-9a-f]{2}(\1[0-9a-f]{2}){4}$/i.test(texto)) return null;
  return texto.toLowerCase().replace(/-/g, ':');
}

/**
 * Porta ou faixa de portas (`443` ou `1000-2000`) → `{ inicio, fim }`, ou null se inválida. `min` = menor porta aceita
 * (1 no destino, 0 na origem); o máximo é 65535 e o início não pode passar do fim.
 */
export function lerFaixaDePorta(valor, { min = 1 } = {}) {
  const r = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(String(valor ?? '').trim());
  if (!r) return null;
  const inicio = Number(r[1]);
  const fim = r[2] === undefined ? inicio : Number(r[2]);
  if (inicio < min || fim > 65535 || inicio > fim) return null;
  return { inicio, fim };
}

/** "8443 9000-9100" ou "8443, 9000-9100" → ['8443', '9000-9100'] (espaço, vírgula ou ponto e vírgula separam). */
export function separarPortas(valor) {
  return String(valor ?? '')
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
}
