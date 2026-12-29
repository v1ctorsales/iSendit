/**
 * VPN IPsec site-to-site (T2, migration 024): opções do pedido, o JSON de `tasks.vpn_info` e o script FortiOS 7.4.
 *
 * SEGURANÇA: a chave pré-compartilhada (PSK) NUNCA chega ao servidor. O script sai com `LINHA_PSK_PENDENTE`; quem copia
 * informa a chave no navegador. Nenhuma função daqui recebe a chave.
 */
import { cidrToMask } from '../net.js';
import { comentarioComMarcador, escapeFortiValue } from './script.js';

const IND = '    ';

/**
 * Linha da PSK no script gravado e no e-mail. De propósito um valor com espaços e SEM aspas: colado como está, o FortiGate
 * recusa a linha, em vez de criar a VPN com uma chave conhecida. O front troca esta linha exata na hora de copiar.
 */
export const LINHA_PSK_PENDENTE = 'set psksecret <PSK PENDENTE: copie o script pelo iSendIt>';

export const NOME_VPN = /^[A-Za-z0-9_-]{1,15}$/;
export const VERSOES_IKE = Object.freeze([2, 1]);
export const PROPOSTAS_VPN = Object.freeze(['aes256-sha256', 'aes128-sha256', 'aes256gcm']);
/** Proposta que só existe no IKEv2. */
export const PROPOSTA_GCM = 'aes256gcm';
export const GRUPOS_DH = Object.freeze([14, 19, 20, 21]);
export const KEYLIFE = Object.freeze({ min: 120, max: 172800, fase1: 86400, fase2: 43200 });
export const SELETORES = Object.freeze(['todos', 'especificos']);
export const DPDS = Object.freeze(['on-idle', 'on-demand']);
export const SERVICO_PADRAO = 'ALL';

/** A phase1 em GCM precisa da PRF no nome; a phase2 não aceita o sufixo. */
export const propostaDaFase1 = (proposta) => (proposta === PROPOSTA_GCM ? 'aes256gcm-prfsha384' : proposta);

export const nomeDaFase2 = (vpn) => `${vpn}_P2`;
/** Regras geradas: redes locais → VPN e VPN → redes locais. */
export const regrasDaVpn = (vpn) => [`${vpn}_OUT`, `${vpn}_IN`];
/** `X_OUT` ou `X_IN` → `X` (sem diferenciar maiúsculas); outro nome = null. */
export const vpnDaRegra = (regra) => /^(.+)_(?:OUT|IN)$/i.exec(String(regra ?? '').trim())?.[1] ?? null;

/**
 * Interfaces WAN de uma localidade: os membros das zonas SD-WAN, menos os túneis: `[{ nome, zona, alias, ip }]`. Espelho de
 * `src/lib/vpn.js` (tipos.test.js compara).
 */
export function wansDaLocalidade(interfaces) {
  const wans = new Map();
  for (const zona of interfaces.filter((i) => i.tipo === 'sdwan')) {
    for (const nome of zona.membros ?? []) {
      const d = zona.detalhes?.[nome];
      if (d?.tunel || wans.has(nome)) continue;
      wans.set(nome, { nome, zona: zona.nome, alias: d?.alias || null, ip: d?.ip || null });
    }
  }
  return [...wans.values()];
}

/** `tasks.vpn_info` decifrado (JSON) → objeto; vazio, null ou inválido = null. */
export function lerVpnInfo(json) {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

const aspas = (valor) => `"${escapeFortiValue(valor)}"`;
const lista = (nomes) => nomes.map(aspas).join(' ');

/** `10.0.0.0/24` → `10.0.0.0 255.255.255.0`. */
const comMascara = (cidr) => {
  const [ip, prefixo] = cidr.split('/');
  return `${ip} ${cidrToMask(prefixo)}`;
};

/** Um item (`edit … next`) no recuo dos outros geradores; linhas `false` ou null são descartadas. */
const item = (edit, ...sets) => [`${IND}edit ${edit}`, ...sets.filter(Boolean).map((l) => `${IND}${l}`), 'next'];
const secao = (nome, ...itens) => [`config ${nome}`, ...itens.flat(), 'end'];

/**
 * Seletores da phase2. `todos` = o padrão do FortiOS (0.0.0.0/0 dos dois lados), nenhuma linha. `especificos`: por nome no
 * IKEv2; no IKEv1, por sub-rede (a Fortinet documenta que seletor por nome em IKEv1 só funciona entre FortiGates).
 */
function linhasDosSeletores(info) {
  if (info.seletores !== 'especificos') return [];
  if (info.ike === 1) {
    return [`set src-subnet ${comMascara(info.cidrLocais[0])}`, `set dst-subnet ${comMascara(info.cidrRemotas[0])}`];
  }
  return [
    'set src-addr-type name',
    'set dst-addr-type name',
    `set src-name ${aspas(info.redesLocais[0])}`,
    `set dst-name ${aspas(info.redesRemotas[0])}`,
  ];
}

/**
 * Script completo: phase1, phase2, rotas (uma e uma blackhole por rede remota expandida) e regras (`gerarRegras`).
 * `info` = o objeto de `tasks.vpn_info`, já validado. Todo item criado leva o marcador do chamado (contrato da 020).
 */
export function buildVpnScript({ nome, info, desc, numeroChamado }) {
  const { fase1, fase2 } = info;
  const marcador = aspas(comentarioComMarcador('', numeroChamado));
  const ikev1 = info.ike === 1;

  const phase1 = item(
    aspas(nome),
    `set interface ${aspas(info.wan.interface)}`,
    `set ike-version ${info.ike}`,
    ikev1 && 'set mode main',
    'set peertype any',
    'set net-device disable',
    `set proposal ${fase1.proposta}`,
    `set dhgrp ${fase1.dh}`,
    `set remote-gw ${info.peer}`,
    LINHA_PSK_PENDENTE,
    `set dpd ${info.dpd}`,
    `set keylife ${fase1.keylife}`,
    `set comments ${aspas(comentarioComMarcador(desc, numeroChamado))}`
  );

  const phase2 = item(
    aspas(nomeDaFase2(nome)),
    `set phase1name ${aspas(nome)}`,
    `set proposal ${fase2.proposta}`,
    `set pfs ${fase2.pfs ? 'enable' : 'disable'}`,
    fase2.pfs && `set dhgrp ${fase2.dh}`,
    'set auto-negotiate enable',
    `set keylifeseconds ${fase2.keylife}`,
    ...linhasDosSeletores(info),
    `set comments ${marcador}`
  );

  // Nas rotas o campo é `comment`, no singular.
  const rotas = info.cidrRemotas.flatMap((cidr) => {
    const dst = `set dst ${comMascara(cidr)}`;
    return [
      ...item(0, dst, `set device ${aspas(nome)}`, `set comment ${marcador}`),
      ...item(0, dst, 'set blackhole enable', 'set distance 254', `set comment ${marcador}`),
    ];
  });

  const regra = (nomeRegra, [origem, destino], [srcaddr, dstaddr]) =>
    item(
      0,
      `set name ${aspas(nomeRegra)}`,
      `set srcintf ${aspas(origem)}`,
      `set dstintf ${aspas(destino)}`,
      `set srcaddr ${lista(srcaddr)}`,
      `set dstaddr ${lista(dstaddr)}`,
      'set action accept',
      'set schedule "always"',
      `set service ${lista(info.servicos)}`,
      `set comments ${marcador}`
    );
  const [saida, entrada] = regrasDaVpn(nome);

  return [
    ...secao('vpn ipsec phase1-interface', phase1),
    ...secao('vpn ipsec phase2-interface', phase2),
    ...secao('router static', rotas),
    ...(info.gerarRegras
      ? secao(
          'firewall policy',
          regra(saida, [info.interfaceLocal, nome], [info.redesLocais, info.redesRemotas]),
          regra(entrada, [nome, info.interfaceLocal], [info.redesRemotas, info.redesLocais])
        )
      : []),
  ].join('\n');
}
