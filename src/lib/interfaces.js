const ALIAS_RE = /^(.*?)\s*\(alias: (.*)\)$/;

/** "port1 (alias: WAN)" → { nome: "port1", alias: "WAN" }. O import grava o alias embutido no nome. */
export function splitAlias(raw) {
  const m = String(raw ?? '').match(ALIAS_RE);
  return m ? { nome: m[1], alias: m[2] } : { nome: String(raw ?? ''), alias: '' };
}

/** Tipos de interface com selo e membros (T0): zona comum e zona SD-WAN. */
export const TIPOS_ZONA = ['zona', 'sdwan'];

/** "Zona SD-WAN: wan1, wan2" (ou "sem membros"); null numa interface comum. `t` = o do useI18n. */
export function detalheDaInterface(t, tipo, membros = []) {
  if (!TIPOS_ZONA.includes(tipo)) return null;
  return membros.length
    ? t(`formularios.interfaceBadge.membros.${tipo}`, { membros: membros.join(', ') })
    : t(`formularios.interfaceBadge.semMembros.${tipo}`);
}
