/**
 * Categorias do inventário de uma localidade (migrations 016 e 017, `objetos.categoria`) e os espaços de nomes do FortiOS.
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
  // T1 (017): perfis de segurança. Só o nome (e, em AV e Web Filter, `flow`/`proxy` no `info`).
  'grupo_perfis',
  'perfil_ssl',
  'perfil_av',
  'perfil_web',
  'perfil_dns',
  'perfil_app',
  'perfil_ips',
]);

/**
 * Perfis de segurança (T1): seção do `show` → categoria. Cada categoria é o seu próprio espaço de nomes (`espacoDe`
 * devolve a própria categoria, como a coluna gerada `objetos.espaco` da 016).
 */
export const SECOES_DE_PERFIL = Object.freeze([
  { secao: 'config firewall profile-group', categoria: 'grupo_perfis', featureSet: false },
  { secao: 'config firewall ssl-ssh-profile', categoria: 'perfil_ssl', featureSet: false },
  { secao: 'config antivirus profile', categoria: 'perfil_av', featureSet: true },
  { secao: 'config webfilter profile', categoria: 'perfil_web', featureSet: true },
  { secao: 'config dnsfilter profile', categoria: 'perfil_dns', featureSet: false },
  { secao: 'config application list', categoria: 'perfil_app', featureSet: false },
  { secao: 'config ips sensor', categoria: 'perfil_ips', featureSet: false },
]);

export const CATEGORIAS_DE_PERFIL = Object.freeze(SECOES_DE_PERFIL.map((s) => s.categoria));

/** Modos NGFW de `config system settings` (`set ngfw-mode`); sem a linha, o padrão do FortiOS. */
export const NGFW_MODOS = Object.freeze(['profile-based', 'policy-based']);
export const NGFW_PADRAO = 'profile-based';

/** Categoria das linhas antigas (antes da 016) e das criadas por `createObjeto`. */
export const CATEGORIA_PADRAO = 'endereco';

/** Espaço de nomes da categoria: `endereco` | `servico` | `usuario` | `grupo_usuario` | a categoria do perfil (T1). */
export function espacoDe(categoria) {
  const c = categoria ?? CATEGORIA_PADRAO;
  if (c === 'endereco' || c === 'grupo_endereco') return 'endereco';
  if (c === 'servico' || c === 'grupo_servico') return 'servico';
  return c;
}
