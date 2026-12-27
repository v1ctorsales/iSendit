/**
 * Geradores dos scripts FortiOS em TEXTO PURO (gravados em tasks.script com script_formato = 'texto').
 *
 * O formato é o mesmo de antes linha a linha: o teste de equivalência (script.test.js) confere que
 * buildPolicyScript(dto) === scriptToText(gerador HTML legado(dto)) em todos os casos da fase 1.
 * Diferenças de propósito (fase 2):
 * - todo valor entre aspas passa por escapeFortiValue (S8): `"` e `\` não fecham mais a string;
 * - itens vazios de lista ("a,,b") são descartados em vez de virar `""`;
 * - o script de address group não começa mais com uma linha em branco.
 * Quebras de linha e caracteres de controle nunca chegam aqui: a validação (zod) recusa com 400.
 *
 * T0 fase 3: MAC, serviço e grupo de serviços seguem o mesmo formato (edit/set com 4 espaços, next/end na coluna 0).
 *
 * Auditoria (020): todo script sai SEMPRE com `set comment`, terminando no marcador `ISendIt#<número do chamado>`
 * (`comentarioComMarcador`). O texto do usuário vem antes, separado por " | "; sem texto, só o marcador. O número é
 * obrigatório: um script sem marcador não pode existir.
 */

import { entradasPorProtocolo } from './servico.js';

const IND = '    ';

/** Escapa um valor para dentro de aspas duplas no CLI do FortiOS: `\` → `\\`, `"` → `\"`. */
export function escapeFortiValue(valor) {
  return String(valor ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

const aspas = (valor) => `"${escapeFortiValue(valor)}"`;

/** Marcador de auditoria no fim do comentário de todo script (exatamente esta grafia). */
export const MARCADOR = 'ISendIt#';

/** O texto do usuário não pode conter o marcador, em nenhuma caixa (ninguém forja o marcador de outro chamado). */
export const MARCADOR_REGEX = /isendit#/i;

/**
 * Limites do texto do usuário no comentário (FortiOS 7.4: policy 1023, objetos 255; o marcador com o separador ocupa até
 * 20). Espelho no front: src/lib/comentario.js (src/lib/comentario.test.js confere que são iguais).
 */
export const MAX_COMENTARIO_REGRA = 1000;
export const MAX_COMENTARIO_OBJETO = 235;

/** Limites do FortiOS 7.4 para o comentário inteiro (já escapado): policy e objetos. */
export const MAX_COMENTARIO_FORTIOS_REGRA = 1023;
export const MAX_COMENTARIO_FORTIOS_OBJETO = 255;

function exigirNumero(numeroChamado) {
  if (!Number.isInteger(numeroChamado) || numeroChamado <= 0) {
    throw new Error('numeroChamado obrigatório (inteiro positivo): um script sem o marcador não pode existir');
  }
}

/**
 * Comentário do script: `ISendIt#123` sem texto; `Texto | ISendIt#123` com. Sem escape aqui: a linha inteira passa por
 * `escapeFortiValue` uma única vez (`aspas`).
 */
export function comentarioComMarcador(texto, numero) {
  exigirNumero(numero);
  const t = String(texto ?? '').trim();
  return t === '' ? `${MARCADOR}${numero}` : `${t} | ${MARCADOR}${numero}`;
}

/** `chave`: o IP pool usa `comments`, no plural (referência de CLI do FortiOS 7.4); o resto, `comment`. */
const linhaComentario = (desc, numeroChamado, chave = 'comment') =>
  `${IND}set ${chave} ${aspas(comentarioComMarcador(desc, numeroChamado))}`;

/** "a, b" → ['a', 'b'] (sem itens vazios). */
export function separarLista(valor) {
  return String(valor ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** "a,b" → `"a" "b"`. */
const varios = (valor) => separarLista(valor).map(aspas).join(' ');

/** Remove o sufixo " (alias: X)" do nome da interface. */
export function cleanAlias(str) {
  if (typeof str === 'string') {
    return str.replace(/\s*\(alias:.*?\)$/, '').trim();
  }
  return str;
}

const linhas = (...partes) => partes.filter((l) => l !== null && l !== undefined && l !== false).join('\n');

/**
 * Campos dos perfis individuais (T1), na ordem da especificação: chave em `perfis` → comando do FortiOS.
 */
export const LINHAS_DE_PERFIL = Object.freeze([
  ['ssl', 'ssl-ssh-profile'],
  ['av', 'av-profile'],
  ['web', 'webfilter-profile'],
  ['dns', 'dnsfilter-profile'],
  ['app', 'application-list'],
  ['ips', 'ips-sensor'],
]);

/**
 * Linhas dos perfis de segurança da policy (T1), já validados no servidor:
 * - `{ tipo: 'individual', inspecao, ssl, av?, web?, dns?, app?, ips? }`: utm-status, inspection-mode e só os perfis
 *   escolhidos;
 * - `{ tipo: 'grupo', grupo }`: utm-status, profile-type group e profile-group (sem inspection-mode nem ssl-ssh-profile:
 *   o grupo já tem o SSL dele, como na especificação).
 * Sem perfis = nenhuma linha (o script fica igual ao de antes da T1).
 */
export function linhasDePerfis(perfis) {
  if (!perfis) return [];
  if (perfis.tipo === 'grupo') {
    return [
      `${IND}set utm-status enable`,
      `${IND}set profile-type group`,
      `${IND}set profile-group ${aspas(perfis.grupo)}`,
    ];
  }
  if (perfis.tipo !== 'individual') return [];
  return [
    `${IND}set utm-status enable`,
    `${IND}set inspection-mode ${perfis.inspecao === 'proxy' ? 'proxy' : 'flow'}`,
    ...LINHAS_DE_PERFIL.filter(([chave]) => (perfis[chave] ?? '') !== '').map(
      ([chave, comando]) => `${IND}set ${comando} ${aspas(perfis[chave])}`
    ),
  ];
}

/**
 * Script "config firewall policy". `interfaceOrigem`/`interfaceDestino` já sem alias. `perfis` (T1, opcional, só com
 * accept): as linhas entram depois de set groups/set users e antes de set nat. `natPool` (023, só com nat enable): nome do
 * IP pool. `centralNat`: true = nenhuma linha de NAT.
 */
export function buildPolicyScript({
  nomeRegra,
  interfaceOrigem,
  interfaceDestino,
  action,
  objetoorigem,
  objetodestino,
  porta,
  objetogrupo,
  objetouser,
  nat,
  natPool,
  centralNat = false,
  desc,
  perfis,
  logTodo = false,
  habilitada = true,
  numeroChamado,
}) {
  exigirNumero(numeroChamado);
  const accept = action === 'accept';
  return linhas(
    'config firewall policy',
    `${IND}edit 0`,
    `${IND}set name ${aspas(nomeRegra)}`,
    `${IND}set srcintf ${aspas(interfaceOrigem)}`,
    `${IND}set dstintf ${aspas(interfaceDestino)}`,
    `${IND}set action ${aspas(accept ? 'accept' : 'deny')}`,
    `${IND}set srcaddr ${varios(objetoorigem)}`,
    `${IND}set dstaddr ${varios(objetodestino)}`,
    `${IND}set schedule "always"`,
    `${IND}set service ${varios(porta)}`,
    separarLista(objetogrupo).length > 0 && `${IND}set groups ${varios(objetogrupo)}`,
    separarLista(objetouser).length > 0 && `${IND}set users ${varios(objetouser)}`,
    ...(accept ? linhasDePerfis(perfis) : []),
    // set nat só quando a ação é accept (contrato).
    // 023: com Central NAT o NAT não é da policy (nenhuma linha); com IP pool, ippool e poolname logo depois.
    accept && !centralNat && `${IND}set nat ${aspas(nat === 'enable' ? 'enable' : 'disable')}`,
    ...(accept && !centralNat && nat === 'enable' && natPool
      ? [`${IND}set ippool enable`, `${IND}set poolname ${aspas(natPool)}`]
      : []),
    // Ajuste de log e status: sempre explícitos, para o analista ver o que será aplicado. Ligado = todas as sessões
    // (`all`); desligado = só eventos de segurança (`utm`, o padrão do FortiOS). As outras opções de log ficam com o
    // padrão do firewall e não aparecem.
    `${IND}set logtraffic ${logTodo ? 'all' : 'utm'}`,
    `${IND}set status ${habilitada === false ? 'disable' : 'enable'}`,
    // Auditoria (020): sempre, com o marcador do chamado no fim.
    linhaComentario(desc, numeroChamado),
    'next',
    'end'
  );
}

/** Protocolos de `firewall service custom` com faixa de portas, e a chave do FortiOS de cada um. */
export const CHAVE_PORTRANGE = Object.freeze({ TCP: 'tcp-portrange', UDP: 'udp-portrange', SCTP: 'sctp-portrange' });

/**
 * Faixas de destino com a de origem (`destino:origem`, a mesma origem em todas), como vão para o `*-portrange`:
 * `faixasDoServico('8443 9000-9100', '1024-2000')` → `'8443:1024-2000 9000-9100:1024-2000'`. As portas já vêm
 * validadas (números e faixas): não vão entre aspas.
 */
export function faixasDoServico(portas, portaOrigem) {
  const origem = String(portaOrigem ?? '').trim();
  return String(portas ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => (origem ? `${p}:${origem}` : p))
    .join(' ');
}

/**
 * Script de objeto: `ip` (address subnet), `fqdn` (address fqdn), `mac` (address type mac), `addressGroup` (addrgrp),
 * `servico` (service custom), `grupoServico` (service group), `vip` (firewall vip) ou `ippool` (firewall ippool). Os campos já vêm validados e normalizados pelo schema
 * (MACs em minúsculas, portas como números e faixas, protocolo da lista).
 */
export function buildObjetoScript({
  formType,
  nomeObj,
  ip,
  masc,
  fqdn,
  membros,
  macs,
  protocolo,
  portas,
  portaOrigem,
  linhas: linhasServico,
  icmpTipo,
  protocoloNumero,
  vip,
  ippool,
  desc,
  numeroChamado,
}) {
  exigirNumero(numeroChamado);
  // Auditoria (020): sempre, com o marcador do chamado no fim.
  const comentario = linhaComentario(desc, numeroChamado);

  // 023: IPs, portas, protocolo e tipo já validados (números e valores de lista): sem aspas, como o FortiOS mostra.
  if (formType === 'vip') {
    return linhas(
      'config firewall vip',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set extip ${vip.extip}`,
      `${IND}set mappedip ${aspas(vip.mappedip)}`,
      `${IND}set extintf ${aspas(vip.extintf)}`,
      ...(vip.portforward
        ? [
            `${IND}set portforward enable`,
            `${IND}set protocol ${vip.protocolo.toLowerCase()}`,
            `${IND}set extport ${vip.extport}`,
            `${IND}set mappedport ${vip.mappedport}`,
          ]
        : []),
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'ippool') {
    return linhas(
      'config firewall ippool',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set type ${ippool.tipo}`,
      `${IND}set startip ${ippool.inicio}`,
      `${IND}set endip ${ippool.fim}`,
      linhaComentario(desc, numeroChamado, 'comments'),
      'next',
      'end'
    );
  }

  if (formType === 'mac') {
    return linhas(
      'config firewall address',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set type mac`,
      `${IND}set macaddr ${varios(macs)}`,
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'servico') {
    const chave = CHAVE_PORTRANGE[protocolo];
    const icmp = String(icmpTipo ?? '').trim();
    // Vários protocolos (ajuste da T0): um `*-portrange` por protocolo, com as linhas dele juntas (TCP, UDP, SCTP). Sem
    // `set protocol`: TCP/UDP/SCTP é o padrão. Sem `linhas`, o formato de um protocolo só (o de antes).
    const faixas = linhasServico?.length
      ? entradasPorProtocolo(linhasServico).map(
          ([p, entradas]) => `${IND}set ${CHAVE_PORTRANGE[p]} ${entradas.join(' ')}`
        )
      : [chave && `${IND}set ${chave} ${faixasDoServico(portas, portaOrigem)}`];
    return linhas(
      'config firewall service custom',
      `${IND}edit ${aspas(nomeObj)}`,
      ...faixas,
      protocolo === 'ICMP' && `${IND}set protocol ICMP`,
      protocolo === 'ICMP' && icmp !== '' && `${IND}set icmptype ${icmp}`,
      protocolo === 'IP' && `${IND}set protocol IP`,
      protocolo === 'IP' && `${IND}set protocol-number ${String(protocoloNumero).trim()}`,
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'grupoServico') {
    return linhas(
      'config firewall service group',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set member ${varios(membros)}`,
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'fqdn') {
    return linhas(
      'config firewall address',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set type fqdn`,
      `${IND}set fqdn ${aspas(fqdn)}`,
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'addressGroup') {
    return linhas(
      'config firewall addrgrp',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set member ${varios(membros)}`,
      comentario,
      'next',
      'end'
    );
  }

  if (formType === 'ip') {
    return linhas(
      'config firewall address',
      `${IND}edit ${aspas(nomeObj)}`,
      `${IND}set subnet ${aspas(`${ip}${masc}`)}`,
      comentario,
      'next',
      'end'
    );
  }

  return '';
}
