/**
 * REFERÊNCIA CONGELADA (só testes): o gerador HTML da fase 1, idêntico ao dos handlers antigos.
 * Na fase 2 o servidor passou a gravar texto puro (server/fortios/script.js); este arquivo existe só
 * para o teste de equivalência: scriptToText(html legado) === texto novo. Não altere.
 */

const COR_VALOR = "<span style='color: #FFB86C;'>";
const IND = '&nbsp;&nbsp;&nbsp;&nbsp;';

/** Remove o sufixo " (alias: X)" do nome da interface. */
export function cleanAlias(str) {
  if (typeof str === 'string') {
    return str.replace(/\s*\(alias:.*?\)$/, '').trim();
  }
  return str;
}

/** "a,b" → `<span>"a"</span> <span>"b"</span>`. */
function formatMultipleValues(value) {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => `${COR_VALOR}"${item.trim()}"</span>`)
      .join(' ');
  }
  return `${COR_VALOR}"${value}"</span>`;
}

/**
 * Script "config firewall policy". `interfaceOrigem`/`interfaceDestino` já sem alias.
 * Devolve o texto sem trim (quem grava faz `.trim()`, como antes).
 */
export function buildPolicyScriptHtml({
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
  desc,
}) {
  const natBinary = nat === 'enable' ? 1 : 0;

  let script = `config firewall policy
${IND}edit 0
${IND}set name ${COR_VALOR}"${nomeRegra}"</span>
${IND}set srcintf ${COR_VALOR}"${interfaceOrigem}"</span>
${IND}set dstintf ${COR_VALOR}"${interfaceDestino}"</span>
${IND}set action ${COR_VALOR}"${action === 'accept' ? 'accept' : 'deny'}"</span>
${IND}set srcaddr ${formatMultipleValues(objetoorigem)}
${IND}set dstaddr ${formatMultipleValues(objetodestino)}
${IND}set schedule ${COR_VALOR}"always"</span>
${IND}set service ${formatMultipleValues(porta)}`;

  if (objetogrupo?.trim()) {
    script += `
${IND}set groups ${formatMultipleValues(objetogrupo)}`;
  }

  if (objetouser?.trim()) {
    script += `
${IND}set users ${formatMultipleValues(objetouser)}`;
  }

  if (action === 'accept') {
    script += `
${IND}set nat ${COR_VALOR}"${natBinary === 1 ? 'enable' : 'disable'}"</span>`;
  }

  // Antes: desc.trim() quebrava com desc undefined (B8). Agora desc é opcional.
  if ((desc ?? '').trim() !== '') {
    script += `
${IND}set comment ${COR_VALOR}"${desc}"</span>`;
  }

  script += `
next
end`;

  return script;
}

/**
 * Script de objeto: `ip` (address subnet), `fqdn` (address fqdn) ou `addressGroup` (addrgrp).
 * O de addressGroup começa com "\n", como antes. Devolve sem trim.
 */
export function buildObjetoScriptHtml({ formType, nomeObj, ip, masc, fqdn, membros, desc }) {
  const comentario = () =>
    desc && desc.trim() !== ''
      ? `
${IND}set comment ${COR_VALOR}"${desc}"</span>`
      : '';

  if (formType === 'fqdn') {
    return `config firewall address
${IND}edit ${COR_VALOR}"${nomeObj}"</span>
${IND}set type ${COR_VALOR}fqdn</span>
${IND}set fqdn ${COR_VALOR}"${fqdn}"</span>${comentario()}
next
end`;
  }

  if (formType === 'addressGroup') {
    const membrosFormatted = membros
      .split(',')
      .map((membro) => `${COR_VALOR}"${membro.trim()}"</span>`)
      .join(' ');
    return `
config firewall addrgrp
${IND}edit ${COR_VALOR}"${nomeObj}"</span>
${IND}set member ${membrosFormatted}${comentario()}
next
end`;
  }

  if (formType === 'ip') {
    return `config firewall address
${IND}edit ${COR_VALOR}"${nomeObj}"</span>
${IND}set subnet ${COR_VALOR}"${ip}${masc}"</span>${comentario()}
next
end`;
  }

  return '';
}
