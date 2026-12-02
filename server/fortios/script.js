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
 */

const IND = '    ';

/** Escapa um valor para dentro de aspas duplas no CLI do FortiOS: `\` → `\\`, `"` → `\"`. */
export function escapeFortiValue(valor) {
  return String(valor ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

const aspas = (valor) => `"${escapeFortiValue(valor)}"`;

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

/** Script "config firewall policy". `interfaceOrigem`/`interfaceDestino` já sem alias. */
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
  desc,
}) {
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
    // set nat só quando a ação é accept (contrato).
    accept && `${IND}set nat ${aspas(nat === 'enable' ? 'enable' : 'disable')}`,
    (desc ?? '').trim() !== '' && `${IND}set comment ${aspas(desc)}`,
    'next',
    'end'
  );
}

/** Script de objeto: `ip` (address subnet), `fqdn` (address fqdn) ou `addressGroup` (addrgrp). */
export function buildObjetoScript({ formType, nomeObj, ip, masc, fqdn, membros, desc }) {
  const comentario = (desc ?? '').trim() !== '' && `${IND}set comment ${aspas(desc)}`;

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
