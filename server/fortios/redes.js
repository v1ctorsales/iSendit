/**
 * Redes IPv4 dos pedidos de VPN (T2), em funções puras: sub-redes do inventário, expansão de grupos, sobreposição.
 *
 * Uma rede é `{ ip, prefixo }`: `ip` é o ENDEREÇO DE REDE como número sem sinal (0 a 2^32 - 1, nunca com operadores de bit
 * de 32 bits do JavaScript, que têm sinal: 200.0.0.0 viraria negativo), `prefixo` de 1 a 32. Nenhum nome vai para log.
 */
import { ipParaNumero } from './nat.js';

/** Redes por lado depois da expansão dos grupos (cada uma vira duas rotas no script). */
export const MAX_REDES_POR_LADO = 100;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const TOTAL = 2 ** 32;

/** IPv4 em decimal com pontos, sem zeros à esquerda. */
export const ehIpv4 = (valor) => IPV4.test(String(valor ?? ''));

/** Quantos endereços tem a rede. */
const tamanho = (prefixo) => 2 ** (32 - prefixo);

const numeroParaIp = (n) => [2 ** 24, 2 ** 16, 2 ** 8, 1].map((base) => Math.floor(n / base) % 256).join('.');

/** Máscara decimal → prefixo, ou null se não for contígua (`255.0.255.0`). */
export function prefixoDaMascara(mascara) {
  if (!ehIpv4(mascara)) return null;
  const enderecos = TOTAL - ipParaNumero(mascara); // contígua = potência de 2
  const bits = Math.log2(enderecos);
  return Number.isInteger(bits) ? 32 - bits : null;
}

/**
 * `info` de um endereço (`set subnet <ip> <máscara>`) → rede normalizada (`10.0.0.5/24` vira `10.0.0.0/24`), ou null se não
 * é uma sub-rede. `/0` também é null: a rota mandaria a internet inteira pelo túnel. `0.0.0.0/32` idem: não é uma rede, e é
 * como um `/0` pedido pelo iSendIt ficava gravado antes da T2 (server/net.js).
 */
export function redeDoInfo(info) {
  const partes = /^set subnet (\S+) (\S+)$/.exec(String(info ?? '').trim());
  if (!partes || !ehIpv4(partes[1])) return null;
  const prefixo = prefixoDaMascara(partes[2]);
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

/** Membros de um grupo (`set member a, b`). */
const membrosDoGrupo = (info) =>
  String(info ?? '')
    .replace(/^set member\s*/, '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

/**
 * Um objeto escolhido → as redes dele, ou null se não serve: tem que ser uma sub-rede ou um grupo em que TODOS os membros,
 * expandidos, são sub-redes do inventário. FQDN, MAC, faixa de IP, VIP, `/0` e membro fora do inventário invalidam o grupo
 * inteiro. Grupo já visitado não é expandido de novo (laço).
 */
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
  return redes; // vazio só se tudo já foi expandido por outro caminho
}

/** Endereço, grupo, VIP e grupo de VIP dividem um espaço de nomes: o nome é único entre eles. */
const DO_ESPACO = ['endereco', 'grupo_endereco', 'vip', 'grupo_vip'];
const indicePorNome = (objetos) =>
  new Map(objetos.filter((o) => DO_ESPACO.includes(o.categoria ?? 'endereco')).map((o) => [o.nome, o]));

/**
 * Nomes escolhidos + objetos do inventário (`{ nome, categoria, info }`) → `{ redes, invalidos }`. Cada rede leva `nome`: o
 * objeto ESCOLHIDO de onde ela veio (para a mensagem de erro). Sem redes repetidas (vale a primeira).
 */
export function expandirRedes(nomes, objetos) {
  const porNome = indicePorNome(objetos);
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

/** Filtro de objetos que servem como rede de VPN: sub-redes e grupos só de sub-redes (o índice é montado uma vez). */
export function filtroDeRedes(objetos) {
  const porNome = indicePorNome(objetos);
  return (o) => porNome.has(o.nome) && Boolean(redesDoObjeto(o.nome, porNome, new Set())?.length);
}

/** Primeira sobreposição (igual, contida ou que contém) entre os dois lados: `{ local, remota }`, ou null. */
export function redesSobrepostas(locais, remotas) {
  for (const local of locais) {
    const remota = remotas.find((r) => seSobrepoem(local, r));
    if (remota) return { local, remota };
  }
  return null;
}
