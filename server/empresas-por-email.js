import { decifrarLinhas } from './campos-cifrados.js';
import { indicesEmailParaBusca } from './cripto.js';
import { falhaNoBanco, supabase } from './supabase.js';

/** LIKE literal (sem curingas) para comparar e-mail sem diferenciar maiúsculas. */
const literal = (v) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Empresas com o e-mail (migration 010: `empresas.email` cifrado, procurado pelo índice cego `email_hash`, que já é
 * normalizado: sem diferenciar maiúsculas nem espaços nas pontas). Linhas legadas, ainda sem hash (antes do backfill),
 * são procuradas pelo texto puro: `exato` (login, como antes) ou `ilike` (e-mail em uso, sem diferenciar maiúsculas).
 * `colunas` precisa ter `uuid`. Devolve até `limite` linhas, já decifradas.
 */
export async function empresasPorEmail(email, colunas, { limite = 2, legado = 'exato' } = {}) {
  const base = () => supabase.from('empresas').select(colunas);
  const porLegado = legado === 'ilike' ? base().ilike('email', literal(email)) : base().eq('email', email);
  const [porHash, antigas] = await Promise.all([
    base().in('email_hash', indicesEmailParaBusca(email)).limit(limite),
    porLegado.is('email_hash', null).limit(limite),
  ]);
  const error = porHash.error || antigas.error;
  if (error) throw falhaNoBanco('Erro ao buscar a empresa por e-mail', error);
  const vistas = new Map();
  for (const linha of [...(porHash.data ?? []), ...(antigas.data ?? [])])
    if (!vistas.has(linha.uuid)) vistas.set(linha.uuid, linha);
  return decifrarLinhas('empresas', [...vistas.values()].slice(0, limite));
}
