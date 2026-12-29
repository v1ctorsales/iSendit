/*
 * Regras dos campos digitados num pedido de objeto ou de VPN, usadas pelos schemas de server/actions/tasks.js e pelo Pedir com
 * IA (server/ia/tipos): o que a IA leu passa pela mesma conferência do envio.
 */
import { ehIpDeNat, ipParaNumero, PROTOCOLOS_VIP, quantidadeDePortas } from './fortios/nat.js';
import { ehIpv4 } from './fortios/redes.js';
import { m } from './i18n.js';

/** Nome de address, addrgrp, service e service group (FortiOS 7.x). */
export const MAX_NOME_OBJETO = 79;
/** MACs por objeto (o FortiOS aceita bem mais; acima disso, melhor um grupo). */
export const MAX_MACS = 50;

/** Número de 0 a 255, como texto: tipo ICMP e número do protocolo IP. */
export const ehByte = (v) => /^\d{1,3}$/.test(v) && Number(v) <= 255;

/** Problemas de um pedido de VIP (023): `[campo, mensagem]`. */
export function problemasDoVip(vip) {
  if (!vip) return [['extip', m('validacao.ipExterno')]];
  const problemas = [];
  if (!ehIpDeNat(vip.extip)) problemas.push(['extip', m('validacao.ipExterno')]);
  if (!ehIpDeNat(vip.mappedip)) problemas.push(['mappedip', m('validacao.ipInterno')]);
  if (!vip.portForward) return problemas;
  if (!PROTOCOLOS_VIP.includes(vip.protocolo)) problemas.push(['protocolo', m('validacao.protocoloVip')]);
  const externas = quantidadeDePortas(vip.extport);
  const internas = quantidadeDePortas(vip.mappedport);
  if (!externas) problemas.push(['extport', m('validacao.portaExterna')]);
  if (!internas) problemas.push(['mappedport', m('validacao.portaInterna')]);
  if (externas && internas && externas !== internas) problemas.push(['mappedport', m('validacao.portasQuantidade')]);
  return problemas;
}

/** Problemas de um pedido de IP pool (023): `[campo, mensagem]`. */
export function problemasDoPool(pool) {
  if (!pool) return [['inicio', m('validacao.ipInicial')]];
  const problemas = [];
  if (!ehIpDeNat(pool.inicio)) problemas.push(['inicio', m('validacao.ipInicial')]);
  if (!ehIpDeNat(pool.fim)) problemas.push(['fim', m('validacao.ipFinal')]);
  if (!problemas.length && ipParaNumero(pool.fim) < ipParaNumero(pool.inicio)) {
    problemas.push(['fim', m('validacao.faixaInvertida')]);
  }
  return problemas;
}

/** IPv4 unicast: fora de 0.0.0.0/8, 127.0.0.0/8 e de 224.0.0.0 em diante (multicast, reservados e broadcast). */
export function ehPeerValido(ip) {
  const primeiro = Number(ip.split('.')[0]);
  return ehIpv4(ip) && primeiro !== 0 && primeiro !== 127 && primeiro < 224;
}
