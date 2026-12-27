const ALIAS_RE = /^(.*?)\s*\(alias: (.*)\)$/;

/** "port1 (alias: WAN)" → { nome: "port1", alias: "WAN" }. O import grava o alias embutido no nome. */
export function splitAlias(raw) {
  const m = String(raw ?? '').match(ALIAS_RE);
  return m ? { nome: m[1], alias: m[2] } : { nome: String(raw ?? ''), alias: '' };
}

/** Tipos de interface com selo e membros (T0): zona comum e zona SD-WAN. */
export const TIPOS_ZONA = ['zona', 'sdwan'];

/**
 * Túneis de VPN (024) pelo nome, para o selo onde só há a lista de nomes (interface externa do VIP): as interfaces do tipo
 * `vpn` e os membros de SD-WAN que são túneis (`detalhes`). Map nome (sem o alias) → `pendente` do chamado ou null.
 */
export function tuneisPorNome(interfaces) {
  const tuneis = new Map();
  for (const i of interfaces) {
    if (i.tipo === 'vpn') tuneis.set(splitAlias(i.nome).nome, i.pendente ?? null);
    for (const [membro, wan] of Object.entries(i.detalhes ?? {})) if (wan?.tunel) tuneis.set(membro, null);
  }
  return tuneis;
}

/**
 * "Zona SD-WAN: wan1, wan2" (ou "sem membros"); "Túnel de VPN" (024); null numa interface comum. `t` = o do useI18n.
 */
export function detalheDaInterface(t, tipo, membros = []) {
  if (tipo === 'vpn') return t('formularios.interfaceBadge.tunel');
  if (!TIPOS_ZONA.includes(tipo)) return null;
  return membros.length
    ? t(`formularios.interfaceBadge.membros.${tipo}`, { membros: membros.join(', ') })
    : t(`formularios.interfaceBadge.semMembros.${tipo}`);
}
