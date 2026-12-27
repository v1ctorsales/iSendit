/**
 * NAT (023): tudo o que é FORMATO de NAT, em funções puras. Nenhum outro arquivo do servidor interpreta o JSON de
 * `objetos.info` (vip, grupo_vip, ippool) nem o de `tasks.nat_info`.
 *
 * `objetos.info` (cifrado):
 * - vip:       { tipo, extip, mappedip, extintf, portforward, protocolo, extport, mappedport }
 * - grupo_vip: { extintf, membros: [] }
 * - ippool:    { tipo, inicio, fim }
 *
 * `tasks.nat_info` (cifrado):
 * - regrafw: { pool } (null sem pool)
 * - vip:     { extip, mappedip, extintf, portforward, protocolo, extport, mappedport }
 * - ippool:  { tipo, inicio, fim }
 *
 * O front tem o espelho da checagem de interface em `src/lib/nat.js` (testados com os mesmos casos).
 */
import { lerFaixaDePorta } from '../net.js';

export const CATEGORIAS_DE_NAT = Object.freeze(['vip', 'grupo_vip', 'ippool']);
export const INTERFACE_QUALQUER = 'any';
export const PROTOCOLOS_VIP = Object.freeze(['TCP', 'UDP']);
/** Tipos de IP pool que podem ser PEDIDOS (os outros são só importados e usados). */
export const TIPOS_IPPOOL = Object.freeze(['overload', 'one-to-one']);
/** VIP que não vale no destino de uma regra comum (é de proxy policy / ZTNA). */
export const TIPO_VIP_NAO_ACEITO = 'access-proxy';

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** IPv4 em decimal com pontos, sem zeros à esquerda e diferente de 0.0.0.0. */
export const ehIpDeNat = (valor) => IPV4.test(String(valor ?? '')) && valor !== '0.0.0.0';

/** IPv4 → número sem sinal (para comparar faixas: `9.0.0.0` < `10.0.0.0`). */
export const ipParaNumero = (ip) =>
  String(ip)
    .split('.')
    .reduce((total, octeto) => total * 256 + Number(octeto), 0);

/** Quantas portas tem `443` (1) ou `1000-1010` (11); null se inválida. */
export function quantidadeDePortas(valor) {
  const faixa = lerFaixaDePorta(valor, { min: 1 });
  return faixa ? faixa.fim - faixa.inicio + 1 : null;
}

/** JSON (já decifrado) → objeto; vazio, inválido ou que não é objeto = null. */
export function lerJsonDeNat(json) {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Escrita                                                             */
/* ------------------------------------------------------------------ */

/** Campos do VIP, normalizados: protocolo e portas só com port forward; `mappedport` ausente = `extport`. */
function camposDoVip({ extip, mappedip, extintf, portforward, protocolo, extport, mappedport }) {
  const pf = Boolean(portforward);
  return {
    extip: extip || null,
    mappedip: mappedip || null,
    extintf: extintf || INTERFACE_QUALQUER,
    portforward: pf,
    protocolo: pf ? String(protocolo || 'tcp').toUpperCase() : null,
    extport: pf ? extport || null : null,
    mappedport: pf ? mappedport || extport || null : null,
  };
}

export const infoDoVip = ({ tipo, ...vip }) => JSON.stringify({ tipo: tipo || 'static-nat', ...camposDoVip(vip) });
export const infoDoGrupoVip = ({ extintf, membros }) =>
  JSON.stringify({ extintf: extintf || INTERFACE_QUALQUER, membros: membros ?? [] });
export const infoDoPool = ({ tipo, inicio, fim }) =>
  JSON.stringify({ tipo: tipo || 'overload', inicio: inicio || null, fim: fim || null });

/** `tasks.nat_info` do chamado (texto puro; quem grava cifra). null = nada a gravar. */
export function natInfoDoChamado(type, dados) {
  if (type === 'regrafw') return dados?.pool ? JSON.stringify({ pool: dados.pool }) : null;
  if (type === 'vip') return JSON.stringify(camposDoVip(dados));
  if (type === 'ippool') return infoDoPool(dados);
  return null;
}

/* ------------------------------------------------------------------ */
/* Leitura                                                             */
/* ------------------------------------------------------------------ */

/** `200.1.1.10 → 10.0.0.5` ou `200.1.1.10 → 10.0.0.5 · TCP 443 → 8443`. */
function descricaoDoVip(v) {
  const enderecos = `${v.extip ?? '?'} → ${v.mappedip ?? '?'}`;
  if (!v.portforward) return enderecos;
  const portas = v.extport ? ` ${v.extport} → ${v.mappedport ?? v.extport}` : '';
  return `${enderecos} · ${v.protocolo ?? 'TCP'}${portas}`;
}

/**
 * Texto legível de um objeto de NAT (o que `objetos.list` devolve em `info`; o JSON cru nunca sai): VIP e pool como
 * acima, grupo de VIP `set member a, b` (como os outros grupos). null se o info não é legível.
 */
export function descricaoDeNat(categoria, info) {
  const v = lerJsonDeNat(info);
  if (!v) return null;
  if (categoria === 'vip') return descricaoDoVip(v);
  if (categoria === 'grupo_vip') return v.membros?.length ? `set member ${v.membros.join(', ')}` : null;
  if (categoria === 'ippool') return `${v.inicio ?? '?'} - ${v.fim ?? '?'} · ${v.tipo ?? 'overload'}`;
  return null;
}

/** O que o front precisa além do texto: `{ tipo, extintf }` (VIP), `{ extintf, membros }` (grupo), `{ tipo }` (pool). */
export function natParaResposta(categoria, info) {
  const v = lerJsonDeNat(info) ?? {};
  if (categoria === 'vip') return { tipo: v.tipo ?? 'static-nat', extintf: v.extintf ?? INTERFACE_QUALQUER };
  if (categoria === 'grupo_vip') return { extintf: v.extintf ?? INTERFACE_QUALQUER, membros: v.membros ?? [] };
  return { tipo: v.tipo ?? 'overload' };
}

/** VIP ou grupo de VIP que pode ir no destino de uma regra (`access-proxy` está no inventário só pelo nome). */
export function ehVipDeDestino(categoria, info) {
  if (categoria === 'grupo_vip') return true;
  return categoria === 'vip' && lerJsonDeNat(info)?.tipo !== TIPO_VIP_NAO_ACEITO;
}

/* ------------------------------------------------------------------ */
/* Interface do VIP                                                    */
/* ------------------------------------------------------------------ */

/**
 * O VIP funciona com a interface de origem da regra? Sim se o `extintf` é `any`, é a própria origem, a origem é `any`, ou
 * a origem é uma zona / zona SD-WAN com o `extintf` entre os membros (o FortiOS não aceita zona no `extintf`).
 * `origem` sem alias; `interfaces`: [{ nome (sem alias), tipo, membros }].
 */
export function interfaceDoVipServe(extintf, origem, interfaces) {
  const ext = extintf || INTERFACE_QUALQUER;
  if (ext === INTERFACE_QUALQUER || origem === INTERFACE_QUALQUER || ext === origem) return true;
  const zona = interfaces.find((i) => i.nome === origem && (i.tipo === 'zona' || i.tipo === 'sdwan'));
  return Boolean(zona?.membros?.includes(ext));
}

/** Interfaces aceitas no `extintf` de um VIP pedido: as comuns e os membros das zonas e zonas SD-WAN (nunca a zona). */
export function interfacesParaVip(interfaces) {
  const nomes = new Set();
  for (const i of interfaces) {
    if (i.tipo === 'zona' || i.tipo === 'sdwan') for (const m of i.membros ?? []) nomes.add(m);
    else nomes.add(i.nome);
  }
  return nomes;
}
