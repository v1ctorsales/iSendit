/*
 * Os termos do "Pedir com IA", em funções puras: comparar nomes sem diferenciar maiúsculas, acentos e separadores, e
 * reconhecer IP, faixa, MAC e domínio num termo. Quem mascara, quem procura e os apelidos usam as mesmas regras.
 */
import { cidrToMask, normalizarMac } from '../net.js';
import { ipParaNumero } from '../fortios/nat.js';
import { ehIpv4, prefixoDaMascara, redeDoInfo } from '../fortios/redes.js';

/** Minúsculas e sem acentos. */
export const dobrar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/** Espaço, `_` e `-` valem o mesmo e somem: `srv totvs 01` = `SRV-TOTVS_01`. */
export const normalizarTermo = (texto) => dobrar(texto).replace(/[\s_-]+/g, '');

/** O termo para comparar com o de antes: mesma palavra escrita com outra caixa ou espaço não mudou. */
export const chaveDoTermo = (termo) => dobrar(termo).trim().replace(/\s+/g, ' ');

/**
 * Palavras que NUNCA são mascaradas, mesmo que sejam o nome de um objeto: não identificam ninguém e a IA precisa delas
 * para entender o pedido. São os genéricos de rede, os protocolos e os serviços que todo FortiGate traz de fábrica.
 */
const GENERICAS = new Set(
  [
    'all any none always lan wan dmz internet vpn tcp udp sctp icmp ip',
    // Serviços padrão do FortiOS (`show firewall service custom` de fábrica).
    'ALL_TCP ALL_UDP ALL_ICMP ALL_ICMP6 AFS3 AH AOL BGP CVSPSERVER DCE-RPC DHCP DHCP6 DNS ESP FINGER FTP FTP_GET FTP_PUT',
    'GOPHER GRE H323 HTTP HTTPS IKE IMAP IMAPS INFO_ADDRESS INFO_REQUEST IRC Internet-Locator-Service KERBEROS L2TP LDAP',
    'LDAP_UDP MGCP MMS MS-SQL MYSQL NFS NNTP NTP NetMeeting ONC-RPC OSPF PC-Anywhere PING PING6 POP3 POP3S PPTP QUAKE',
    'RADIUS RADIUS-OLD RAUDIO RDP REXEC RIP RLOGIN RSH RTSP SAMBA SCCP SIP SIP-MSNmessenger SMB SMTP SMTPS SNMP SOCKS',
    'SQUID SSH SYSLOG TALK TELNET TFTP TIMESTAMP TRACEROUTE UUCP VDOLIVE VNC WAIS WINFRAME WINS X-WINDOWS webproxy',
  ]
    .join(' ')
    .split(' ')
    .map(normalizarTermo)
);

/** Genérica ou só dígitos (um serviço chamado `443` não pode esconder a porta). */
export const ehGenerica = (texto) => {
  const termo = normalizarTermo(texto);
  return GENERICAS.has(termo) || /^\d+$/.test(termo);
};

const DOMINIO = /^(?:\*\.)?(?:[\p{L}\p{N}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}])?\.)+\p{L}{2,}$/u;

/** `aabb.ccdd.eeff` também é MAC. */
function lerMac(texto) {
  const pontos = /^([0-9a-f]{4})\.([0-9a-f]{4})\.([0-9a-f]{4})$/i.exec(texto);
  return normalizarMac(pontos ? pontos.slice(1).join('').match(/../g).join(':') : texto);
}

/** `10.0.0.5`, `10.0.0.0/24`, `10.0.0.0/255.255.255.0` ou com espaço → `{ ip, prefixo }`, ou null. */
function lerRede(texto) {
  const m = /^([\d.]+)(?:\s*\/\s*(\d{1,2})|\s*[/\s]\s*([\d.]{7,}))?$/.exec(texto);
  if (!m || !ehIpv4(m[1])) return null;
  const prefixo = m[3] ? prefixoDaMascara(m[3]) : Number(m[2] ?? 32);
  return prefixo === null || prefixo > 32 ? null : { ip: m[1], prefixo };
}

const PALAVRA_MASCARA =
  /[\s,(]*(?:com |with )?(?:a )?(?:mascara|(?:sub)?net ?mask|subnet mask|mask)(?: de| of)?\s*[:=]?\s*/;

/**
 * Um IP ou rede digitados num pedido: `{ ip, prefixo, inicio, fim, temMascara }` com o endereço de rede em `ip`, ou null. Aceita
 * também "10.0.5.0 máscara 255.255.255.0".
 */
export function lerIpDigitado(texto) {
  const rede = lerRede(dobrar(texto).trim().replace(PALAVRA_MASCARA, ' / ').replace(/\)$/, ''));
  if (!rede) return null;
  const intervalo = rede.prefixo && lerIntervalo(rede);
  if (rede.prefixo && !intervalo) return null;
  const { inicio, fim } = intervalo || { inicio: 0, fim: 2 ** 32 - 1 };
  return { ip: numeroParaIp(inicio), prefixo: rede.prefixo, inicio, fim, temMascara: !ehIpv4(String(texto).trim()) };
}

/** `10.0.0.1-10.0.0.9` ou `10.0.0.1-9` → `{ inicio, fim }` em número, ou null. */
export function lerFaixa(texto) {
  const m = /^([\d.]+)\s*[-–]\s*([\d.]+)$/.exec(texto);
  if (!m || !ehIpv4(m[1])) return null;
  const fim = m[2].includes('.') ? m[2] : m[1].replace(/\d+$/, m[2]);
  if (!ehIpv4(fim)) return null;
  const faixa = { inicio: ipParaNumero(m[1]), fim: ipParaNumero(fim) };
  return faixa.fim >= faixa.inicio ? faixa : null;
}

/**
 * O que é o termo:
 * - `qualquer`: `*`, `all`, `any` ou `0.0.0.0/0`;
 * - `ip`: `{ inicio, fim }` e, se for IP ou rede, `ip` (o endereço de rede) e `prefixo`;
 * - `mac`: `{ mac }`; `dominio`: `{ dominio }`; `email`;
 * - `texto`: o resto.
 */
export function lerTermo(termo) {
  let texto = String(termo ?? '').trim();
  // De uma URL, só o endereço do servidor.
  const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^\s/@]*@)?([^\s/:?#]+)/i.exec(texto);
  if (url) texto = url[1];
  if (['*', 'all', 'any'].includes(dobrar(texto))) return { tipo: 'qualquer' };

  const rede = lerRede(texto);
  if (rede?.prefixo === 0) return { tipo: 'qualquer' };
  const intervalo = rede && lerIntervalo(rede);
  if (intervalo) return { tipo: 'ip', ...intervalo };
  const faixa = lerFaixa(texto);
  if (faixa) return { tipo: 'ip', ...faixa };

  const mac = lerMac(texto);
  if (mac) return { tipo: 'mac', mac };
  if (/^[^\s@]+@[^\s@]+$/.test(texto)) return { tipo: 'email' };
  const servidor = texto.replace(/(?::\d+)?\/.*$/, '');
  if (DOMINIO.test(servidor)) return { tipo: 'dominio', dominio: servidor.toLowerCase() };
  return { tipo: 'texto' };
}

/** O endereço de rede e o intervalo dela, ou null (`0.0.0.0/32`). */
function lerIntervalo({ ip, prefixo }) {
  const rede = redeDoInfo(`set subnet ${ip} ${cidrToMask(prefixo)}`);
  return rede && comIntervalo(rede);
}
const comIntervalo = ({ ip, prefixo }) => ({ inicio: ip, fim: ip + 2 ** (32 - prefixo) - 1, prefixo });

/** `info` de um endereço (sub-rede ou faixa) → `{ inicio, fim }`, ou null. */
export function intervaloDoInfo(info) {
  const rede = redeDoInfo(info);
  if (rede) return comIntervalo(rede);
  const m = /^set start-ip (\S+)(?: set end-ip (\S+))?$/.exec(String(info ?? '').trim());
  return m ? lerFaixa(`${m[1]}-${m[2] ?? m[1]}`) : null;
}

export const numeroParaIp = (n) => [2 ** 24, 2 ** 16, 2 ** 8, 1].map((base) => Math.floor(n / base) % 256).join('.');

/** Corta sem partir um caractere ao meio. */
export function cortar(texto, max) {
  if (texto.length <= max) return texto;
  const corte = texto.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(corte) ? corte.slice(0, -1) : corte;
}
