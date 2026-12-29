/*
 * Os parâmetros de criptografia de uma VPN como as pessoas escrevem (em geral colados da tabela do outro lado) → os valores do
 * pedido, em funções puras. ⚠ Cada função devolve TUDO o que leu, inclusive o que o iSendIt não oferece (`3des`, DH 2): quem
 * usa decide. Trocar pelo mais próximo deixaria a VPN sem subir.
 */
import { PROPOSTA_GCM } from '../fortios/vpn.js';
import { dobrar } from './termos.js';

const unicos = (lista) => [...new Set(lista)];

/* ------------------------------------------------------------------ */
/* Proposta (cifra e hash)                                             */
/* ------------------------------------------------------------------ */

const CIFRA = /aes(?:gcm(?:8|12|16)(?=128|192|256)|gcm|cbc|ctr)?(128|192|256)?(?:gcm(?:8|12|16)?|cbc|ctr)?/g;
const OUTRA_CIFRA = /3des|tripledes|(?:chacha20|poly1305)+|blowfish|camellia|aria|seed/g;
const HASH = /sha2?(256|384|512)|sha1|md5|sha2?/g;

/** Uma parte do texto → `{ cifras, hashes }`. "AES 256 bits" e "aes256" são a mesma coisa. */
function lerParte(texto) {
  const compacto = dobrar(texto)
    .replace(/\bbits?\b/g, '')
    .replace(/[^a-z0-9]/g, '');
  const cifras = [...compacto.matchAll(CIFRA)].map(([tudo, bits]) => ({ bits: bits ?? '', gcm: tudo.includes('gcm') }));
  const outras = [...(compacto.match(OUTRA_CIFRA) ?? []), ...(/\bdes\b/i.test(texto) ? ['des'] : [])];
  return {
    cifras: [...cifras, ...outras.map((nome) => ({ nome }))],
    hashes: unicos(
      [...compacto.matchAll(HASH)].map(([tudo, bits]) => (bits ? `sha${bits}` : tudo === 'md5' ? tudo : 'sha1'))
    ),
  };
}

/** A proposta com o nome que ela tem no pedido, ou o que foi lido, para comparar com as aceitas. null = falta o hash. */
function nomeDaProposta({ nome, bits, gcm }, hash) {
  if (nome) return nome;
  if (!gcm) return bits && hash ? `aes${bits}-${hash}` : null;
  // O pedido só oferece o GCM de 256 bits, que na fase 1 leva a PRF SHA384.
  const oDoPedido = bits === '256' && (!hash || hash === 'sha384');
  return oDoPedido ? PROPOSTA_GCM : `aes${bits}gcm${hash ? `-${hash}` : ''}`;
}

/** `AES-256 / SHA-256`, `aes256-sha256`, `AES256-GCM`… → `['aes256-sha256']`. Vazio = nada legível ou incompleto. */
export function lerPropostas(texto) {
  const inteiro = lerParte(texto);
  const uma = inteiro.cifras.length <= 1 && inteiro.hashes.length <= 1;
  const partes = uma ? [inteiro] : texto.split(/[,;|\n]|\s(?:ou|or|e|and)\s/i).map(lerParte);
  const comCifra = partes.filter((p) => p.cifras.length);
  // Uma lista de cifras e outra de hashes ("AES-256, AES-128 / SHA-256"): o outro lado aceita qualquer par.
  const separadas = comCifra.some((p) => !p.hashes.length && p.cifras.some((c) => !c.gcm && !c.nome));
  const pares = (p) => p.cifras.flatMap((c) => (p.hashes.length ? p.hashes : [null]).map((h) => nomeDaProposta(c, h)));
  return unicos((separadas ? [inteiro] : comCifra).flatMap(pares)).filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Grupo DH, IKE, DPD e tempo                                          */
/* ------------------------------------------------------------------ */

const DH_PELO_TAMANHO = {
  modp: { 768: 1, 1024: 2, 1536: 5, 2048: 14, 3072: 15, 4096: 16, 6144: 17, 8192: 18 },
  ecp: { 192: 25, 224: 26, 256: 19, 384: 20, 521: 21 },
};

/** `Group 14`, `DH14`, `modp2048`, `Group 14 (2048-bit)`, `14, 19` → `[14]`… */
export function lerGruposDh(texto) {
  const comNumero = dobrar(texto)
    .replace(/(modp|ecp)[\s_-]*(\d+)/g, (_t, tipo, n) => ` ${DH_PELO_TAMANHO[tipo][n] ?? 0} `)
    .replace(/(?:curve|x)[\s_-]*25519/g, ' 31 ');
  const pequenos = [...comNumero.matchAll(/(?<!\d)\d{1,2}(?!\d)/g)].map(([n]) => Number(n));
  if (pequenos.length) return unicos(pequenos);
  return unicos([...comNumero.matchAll(/\d{3,4}/g)].map(([n]) => DH_PELO_TAMANHO.modp[n]).filter(Boolean));
}

/** `IKEv2`, `v1`, `2` → `[2]`… */
export const lerVersoesIke = (texto) => unicos([...texto.matchAll(/(?<!\d)\d(?!\d)/g)].map(([n]) => Number(n)));

/** `on idle`, `on-demand` → o valor do pedido; outra coisa volta como foi escrita. */
export function lerDpd(texto) {
  const termo = dobrar(texto);
  if (/idle/.test(termo)) return ['on-idle'];
  return [/demand/.test(termo) ? 'on-demand' : texto];
}

const SEGUNDOS = [
  [/^(?:s|sec|secs|second|seconds|seg|segs|segundo|segundos)$/, 1],
  [/^(?:m|min|mins|minute|minutes|minuto|minutos)$/, 60],
  [/^(?:h|hs|hr|hrs|hour|hours|hora|horas)$/, 3600],
  [/^(?:d|day|days|dia|dias)$/, 86400],
];

/** `8h`, `480 min`, `28.800 s`, `28800`, `28800 (8 hours)` → segundos, ou null. Limite em KB não é tempo. */
export function lerTempo(texto) {
  const semMilhar = dobrar(texto).replace(/(?<!\d)(\d{1,3})[.,](\d{3})(?!\d)/g, '$1$2');
  const tempos = [...semMilhar.matchAll(/(\d+)\s*([a-z]*)/g)].flatMap(([, n, unidade]) => {
    const fator = unidade ? SEGUNDOS.find(([regex]) => regex.test(unidade))?.[1] : 1;
    return fator ? [Number(n) * fator] : [];
  });
  return unicos(tempos).length === 1 ? tempos[0] : null;
}
