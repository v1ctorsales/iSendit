/**
 * Redes IPv4 da VPN (T2) no front: sub-redes do inventário, expansão de grupos e sobreposição, para avisar enquanto a pessoa
 * escolhe. Espelha `server/fortios/redes.js` (o servidor confere de novo); os dois rodam os mesmos casos
 * (`server/fortios/__fixtures__/casos-redes.js`).
 *
 * Rede = `{ ip, prefixo }`: `ip` é o endereço de rede como número sem sinal, `prefixo` de 1 a 32.
 */
import { ipParaNumero } from './nat';
import { isIPv4, prefixToMask } from './net';

export const MAX_REDES_POR_LADO = 100;

const PREFIXOS = new Map(Array.from({ length: 33 }, (_, p) => [prefixToMask(p), p]));
const tamanho = (prefixo) => 2 ** (32 - prefixo);
const numeroParaIp = (n) => [2 ** 24, 2 ** 16, 2 ** 8, 1].map((base) => Math.floor(n / base) % 256).join('.');

/** `set subnet <ip> <máscara>` → rede normalizada, ou null (FQDN, MAC, faixa, `/0`, `0.0.0.0/32`). */
export function redeDoInfo(info) {
  const partes = /^set subnet (\S+) (\S+)$/.exec(String(info ?? '').trim());
  if (!partes || !isIPv4(partes[1])) return null;
  const prefixo = PREFIXOS.get(partes[2]);
  if (!prefixo) return null;
  const ip = ipParaNumero(partes[1]);
  if (ip === 0 && prefixo === 32) return null;
  return { ip: ip - (ip % tamanho(prefixo)), prefixo };
}

export const redeParaCidr = ({ ip, prefixo }) => `${numeroParaIp(ip)}/${prefixo}`;

export const ipNaRede = (ip, rede) => {
  const n = ipParaNumero(ip);
  return n >= rede.ip && n < rede.ip + tamanho(rede.prefixo);
};

const seSobrepoem = (a, b) => a.ip < b.ip + tamanho(b.prefixo) && b.ip < a.ip + tamanho(a.prefixo);

const membrosDoGrupo = (info) =>
  String(info ?? '')
    .replace(/^set member\s*/, '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

/** Um objeto → as redes dele, ou null se ele (ou algum membro) não é uma sub-rede do inventário. */
function redesDoObjeto(nome, porNome, visitados) {
  const objeto = porNome.get(nome);
  const categoria = objeto && (objeto.categoria ?? 'endereco');
  if (categoria === 'endereco') {
    const rede = redeDoInfo(objeto.info);
    return rede && [rede];
  }
  if (categoria !== 'grupo_endereco') return null;
  visitados.add(nome);
  const membros = membrosDoGrupo(objeto.info);
  if (!membros.length) return null;
  const redes = [];
  for (const membro of membros) {
    if (visitados.has(membro)) continue;
    const doMembro = redesDoObjeto(membro, porNome, visitados);
    if (!doMembro) return null;
    redes.push(...doMembro);
  }
  return redes;
}

const ESPACO_ENDERECO = ['endereco', 'grupo_endereco', 'vip', 'grupo_vip'];
const doEspacoEndereco = (o) => ESPACO_ENDERECO.includes(o.categoria ?? 'endereco');
const indice = (objetos) => new Map(objetos.filter(doEspacoEndereco).map((o) => [o.nome, o]));

/** Nomes escolhidos → `{ redes: [{ ip, prefixo, nome }], invalidos }` (`nome` = o objeto escolhido), sem redes repetidas. */
export function expandirRedes(nomes, objetos) {
  const porNome = indice(objetos);
  const invalidos = [];
  const unicas = new Map();
  for (const nome of nomes) {
    const redes = redesDoObjeto(nome, porNome, new Set());
    if (!redes?.length) invalidos.push(nome);
    for (const rede of redes ?? []) {
      const cidr = redeParaCidr(rede);
      if (!unicas.has(cidr)) unicas.set(cidr, { ...rede, nome });
    }
  }
  return { redes: [...unicas.values()], invalidos };
}

/** Filtro das sugestões: `(objeto) => boolean`, só sub-redes e grupos só de sub-redes (o índice é montado uma vez). */
export function filtroDeRedes(objetos) {
  const porNome = indice(objetos);
  return (o) => doEspacoEndereco(o) && Boolean(redesDoObjeto(o.nome, porNome, new Set())?.length);
}

/** Primeira sobreposição entre os dois lados: `{ local, remota }`, ou null. */
export function redesSobrepostas(locais, remotas) {
  for (const local of locais) {
    const remota = remotas.find((r) => seSobrepoem(local, r));
    if (remota) return { local, remota };
  }
  return null;
}
