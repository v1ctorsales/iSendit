/**
 * NAT no front (023): situação da localidade, sugestões e a checagem da interface do VIP. Espelha `server/fortios/nat.js`
 * e `server/regra-inventario.js` (o servidor confere de novo; `nat.test.js` roda os mesmos casos nos dois).
 */
import { splitAlias } from './interfaces';
import { isFaixaDePorta, isIPv4 } from './net';

export const INTERFACE_QUALQUER = 'any';
const TIPOS_ZONA = ['zona', 'sdwan'];

/** Texto do estado do Central NAT (`configuracoes.localidades.centralNat.*`). */
export const estadoDoCentralNat = (centralNat) =>
  centralNat === true ? 'ligado' : centralNat === false ? 'desligado' : 'desconhecido';

/**
 * O que a localidade permite: `ok` (IP pool e VIP liberados), `central_nat` (ligado: sem opções de NAT) ou `reimportar`
 * (importada com os comandos antigos: NAT comum funciona, pool e VIP não). null enquanto o inventário carrega.
 */
export function situacaoDoNat(inventarioStatus) {
  if (!inventarioStatus) return null;
  if (inventarioStatus.centralNat === true) return 'central_nat';
  return inventarioStatus.centralNat === false ? 'ok' : 'reimportar';
}

/** Opções da seção NAT. */
export const OPCOES_NAT = Object.freeze(['sem', 'interface', 'pool']);

/** `nat` e `natPool` do payload de `createRegra`. Com Central NAT ou Negar, sempre `disable` e sem pool. */
export function natDoPayload({ opcao, pool }, { action, situacao }) {
  if (action !== 'accept' || situacao === 'central_nat' || opcao === 'sem') return { nat: 'disable', natPool: null };
  return { nat: 'enable', natPool: opcao === 'pool' ? pool : null };
}

/**
 * O VIP funciona com a interface de origem? Sim se o `extintf` é `any`, é a origem (sem alias), a origem é `any`, ou a
 * origem é uma zona / zona SD-WAN com o `extintf` entre os membros. `interfaces`: `[{ nome, tipo, membros }]`.
 */
export function interfaceDoVipServe(extintf, origem, interfaces) {
  const ext = extintf || INTERFACE_QUALQUER;
  const nomeOrigem = splitAlias(origem).nome;
  if (ext === INTERFACE_QUALQUER || nomeOrigem === INTERFACE_QUALQUER || ext === nomeOrigem) return true;
  const zona = interfaces.find((i) => splitAlias(i.nome).nome === nomeOrigem && TIPOS_ZONA.includes(i.tipo));
  return Boolean(zona?.membros?.some((m) => splitAlias(m).nome === ext));
}

/** VIPs do destino que não servem para a origem: `[{ nome, extintf }]` (vazio sem origem escolhida). */
export function vipsComInterfaceErrada(vips, origem, interfaces) {
  if (!origem) return [];
  return vips
    .filter((v) => !interfaceDoVipServe(v.nat?.extintf, origem, interfaces))
    .map((v) => ({ nome: v.nome, extintf: v.nat?.extintf ?? INTERFACE_QUALQUER }));
}

/** Interfaces aceitas no `extintf` de um VIP pedido: as comuns e os membros das zonas (nunca a zona), sem alias. */
export function interfacesParaVip(interfaces) {
  const nomes = new Set();
  for (const i of interfaces) {
    if (TIPOS_ZONA.includes(i.tipo)) for (const m of i.membros ?? []) nomes.add(splitAlias(m).nome);
    else nomes.add(splitAlias(i.nome).nome);
  }
  nomes.delete(INTERFACE_QUALQUER);
  return [INTERFACE_QUALQUER, ...nomes];
}

/** IPv4 → número sem sinal (faixa do IP pool: `9.0.0.0` < `10.0.0.0`). */
export const ipParaNumero = (ip) =>
  String(ip)
    .trim()
    .split('.')
    .reduce((total, octeto) => total * 256 + Number(octeto), 0);

/** Quantas portas tem `443` (1) ou `1000-1010` (11). A porta já foi validada (`isFaixaDePorta`). */
export function quantidadeDePortas(valor) {
  const [inicio, fim = inicio] = String(valor).trim().split('-').map(Number);
  return fim - inicio + 1;
}

/* ------------------------------------------------------------------ */
/* Formulário de VIP e IP pool (Enviar objeto e painel Novo objeto)    */
/* ------------------------------------------------------------------ */

export const PROTOCOLOS_VIP = Object.freeze(['TCP', 'UDP']);
export const TIPOS_IPPOOL = Object.freeze(['overload', 'one-to-one']);

/** Id do campo de cada chave do VIP e do IP pool no formulário (erros do ObjetoForm). */
export const idDoCampoNat = (campo) => `obj-nat-${campo}`;

/** `internaEditada`: enquanto false, a porta interna acompanha a externa. */
export const VIP_INICIAL = Object.freeze({
  extip: '',
  mappedip: '',
  extintf: INTERFACE_QUALQUER,
  portForward: false,
  protocolo: 'TCP',
  extport: '',
  mappedport: '',
  internaEditada: false,
});
export const POOL_INICIAL = Object.freeze({ tipo: 'overload', inicio: '', fim: '' });

/** Muda um campo do VIP. A porta interna acompanha a externa até ser editada. */
export function mudarVip(vip, campo, valor) {
  if (campo === 'extport' && !vip.internaEditada) return { ...vip, extport: valor, mappedport: valor };
  if (campo === 'mappedport') return { ...vip, mappedport: valor, internaEditada: true };
  return { ...vip, [campo]: valor };
}

const ehIpDeNat = (ip) => isIPv4(ip) && ip.trim() !== '0.0.0.0';

/** `[{ campo, motivo }]`, motivo `obrigatorio | invalido | quantidade` (as regras do servidor). */
export function problemasDoVip(vip) {
  const out = [];
  const conferir = (campo, valido) => {
    const valor = vip[campo].trim();
    if (!valor) out.push({ campo, motivo: 'obrigatorio' });
    else if (!valido(valor)) out.push({ campo, motivo: 'invalido' });
    else return true;
    return false;
  };
  conferir('extip', ehIpDeNat);
  conferir('mappedip', ehIpDeNat);
  if (!vip.portForward) return out;
  const externa = conferir('extport', (v) => isFaixaDePorta(v));
  const interna = conferir('mappedport', (v) => isFaixaDePorta(v));
  if (externa && interna && quantidadeDePortas(vip.extport) !== quantidadeDePortas(vip.mappedport)) {
    out.push({ campo: 'mappedport', motivo: 'quantidade' });
  }
  return out;
}

/** `[{ campo, motivo }]`, motivo `obrigatorio | invalido | invertida`. */
export function problemasDoPool(pool) {
  const out = [];
  for (const campo of ['inicio', 'fim']) {
    if (!pool[campo].trim()) out.push({ campo, motivo: 'obrigatorio' });
    else if (!ehIpDeNat(pool[campo])) out.push({ campo, motivo: 'invalido' });
  }
  if (!out.length && ipParaNumero(pool.fim) < ipParaNumero(pool.inicio))
    out.push({ campo: 'fim', motivo: 'invertida' });
  return out;
}

/** O `vip` do payload de `createObjeto` (sem port forward, protocolo e portas não vão). */
export const vipDoPayload = (vip) => ({
  extip: vip.extip.trim(),
  mappedip: vip.mappedip.trim(),
  extintf: vip.extintf,
  portForward: vip.portForward,
  ...(vip.portForward
    ? { protocolo: vip.protocolo, extport: vip.extport.trim(), mappedport: vip.mappedport.trim() }
    : {}),
});

/** O `ippool` do payload de `createObjeto`. */
export const poolDoPayload = (pool) => ({ tipo: pool.tipo, inicio: pool.inicio.trim(), fim: pool.fim.trim() });

/** Descrição do VIP como a do inventário (`objetos.list`): `200.1.1.10 → 10.0.0.5 · TCP 443 → 8443`. */
export function descricaoDoVip({ extip, mappedip, portForward, protocolo, extport, mappedport }) {
  const enderecos = `${extip} → ${mappedip}`;
  return portForward ? `${enderecos} · ${protocolo} ${extport} → ${mappedport}` : enderecos;
}

/** Descrição do IP pool: `200.1.1.20 - 200.1.1.30 · overload`. */
export const descricaoDoPool = ({ tipo, inicio, fim }) => `${inicio} - ${fim} · ${tipo}`;
