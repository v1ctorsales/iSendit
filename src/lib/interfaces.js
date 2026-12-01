const ALIAS_RE = /^(.*?)\s*\(alias: (.*)\)$/;

/** "port1 (alias: WAN)" → { nome: "port1", alias: "WAN" }. O import grava o alias embutido no nome. */
export function splitAlias(raw) {
  const m = String(raw ?? '').match(ALIAS_RE);
  return m ? { nome: m[1], alias: m[2] } : { nome: String(raw ?? ''), alias: '' };
}
