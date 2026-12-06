/**
 * Inventário da localidade no front (T0): que categoria vale em cada campo do formulário de regra. Espelha
 * `server/regra-inventario.js` (o servidor confere de novo; este é só para a lista de sugestões).
 */

export const CATEGORIA_PADRAO = 'endereco';

/** Linhas anteriores à 016 não têm categoria: são endereços. */
export const categoriaDe = (o) => o.categoria ?? CATEGORIA_PADRAO;

export const temMac = (o) => Boolean(o.info && o.info.toLowerCase().includes('set macaddr'));

const GRUPOS = new Set(['grupo_endereco', 'grupo_servico', 'grupo_usuario']);

/** Campo do formulário → aceita o objeto? */
export const ACEITA = {
  enderecoOrigem: (o) => ['endereco', 'grupo_endereco'].includes(categoriaDe(o)),
  // Destino sem MAC (contrato: objetos com `set macaddr` não aparecem como destino).
  enderecoDestino: (o) => ['endereco', 'grupo_endereco'].includes(categoriaDe(o)) && !temMac(o),
  servico: (o) => ['servico', 'grupo_servico'].includes(categoriaDe(o)),
  usuario: (o) => categoriaDe(o) === 'usuario',
  grupoUsuario: (o) => categoriaDe(o) === 'grupo_usuario',
};

/** `set member a, b` → `a, b` (mais legível na lista de sugestões). */
const infoLegivel = (o) => (o.info ? o.info.replace(/^set member\s+/, '') : o.info);

/** Sugestões do ChipsInput para um campo: `[{ nome, info, grupo }]`. */
export function sugestoesDoCampo(objetos, campo) {
  const aceita = ACEITA[campo];
  return objetos.filter(aceita).map((o) => ({ nome: o.nome, info: infoLegivel(o), grupo: GRUPOS.has(categoriaDe(o)) }));
}
