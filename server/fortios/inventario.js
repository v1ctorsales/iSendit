/**
 * Categorias do inventário de uma localidade (migration 016, `objetos.categoria`) e os espaços de nomes do FortiOS.
 *
 * No FortiOS, `firewall address` e `firewall addrgrp` dividem um espaço de nomes (um addrgrp não pode ter o nome de um
 * address), `service custom` e `service group` dividem outro, e `user local` e `user group` têm um cada. Um address e
 * um service podem ter o mesmo nome (ex.: `DNS`): estão em espaços diferentes. A unicidade no banco é por
 * `(empresa, localidade, espaco, nome_hash)`, e a coluna `espaco` é gerada a partir da categoria com a mesma regra
 * de `espacoDe` (016).
 */
export const CATEGORIAS = Object.freeze([
  'endereco',
  'grupo_endereco',
  'servico',
  'grupo_servico',
  'usuario',
  'grupo_usuario',
]);

/** Categoria das linhas antigas (antes da 016) e das criadas por `createObjeto`. */
export const CATEGORIA_PADRAO = 'endereco';

/** Espaço de nomes da categoria: `endereco` | `servico` | `usuario` | `grupo_usuario`. */
export function espacoDe(categoria) {
  const c = categoria ?? CATEGORIA_PADRAO;
  if (c === 'endereco' || c === 'grupo_endereco') return 'endereco';
  if (c === 'servico' || c === 'grupo_servico') return 'servico';
  return c;
}
