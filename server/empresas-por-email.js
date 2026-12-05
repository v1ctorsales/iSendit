import { decifrarLinhas } from './campos-cifrados.js';
import { indicesEmailParaBusca } from './cripto.js';
import { falhaNoBanco, supabase } from './supabase.js';

/** LIKE literal (sem curingas) para comparar e-mail sem diferenciar maiúsculas. */
const literal = (v) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Chave de cada tabela (para deduplicar as linhas achadas pelo hash e pelo legado). */
const CHAVE = { empresas: 'uuid', usuarios: 'id' };

/**
 * Linhas de `empresas` ou `usuarios` com o e-mail (cifrado, procurado pelo índice cego `email_hash`, já normalizado: sem
 * diferenciar maiúsculas nem espaços nas pontas; `indicesEmailParaBusca` considera também a chave de índice anterior).
 *
 * Só `empresas` tem legado (linhas ainda sem hash, antes do backfill da 010): procuradas pelo texto puro, `exato` (login,
 * como antes) ou `ilike` (e-mail em uso, sem diferenciar maiúsculas). `usuarios` nasce cifrado (012): só o hash.
 * `colunas` precisa ter a chave da tabela (`uuid` / `id`). Devolve até `limite` linhas, já decifradas.
 */
export async function linhasPorEmail(tabela, email, colunas, { limite = 2, legado = 'exato' } = {}) {
  const chave = CHAVE[tabela];
  if (!chave) throw new Error(`tabela sem e-mail: ${tabela}`);
  const base = () => supabase.from(tabela).select(colunas);
  const consultas = [base().in('email_hash', indicesEmailParaBusca(email)).limit(limite)];
  if (tabela === 'empresas') {
    const porLegado = legado === 'ilike' ? base().ilike('email', literal(email)) : base().eq('email', email);
    consultas.push(porLegado.is('email_hash', null).limit(limite));
  }
  const resultados = await Promise.all(consultas);
  const error = resultados.find((r) => r.error)?.error;
  if (error) throw falhaNoBanco(`Erro ao buscar ${tabela} por e-mail`, error);
  const vistas = new Map();
  for (const linha of resultados.flatMap((r) => r.data ?? []))
    if (!vistas.has(linha[chave])) vistas.set(linha[chave], linha);
  return decifrarLinhas(tabela, [...vistas.values()].slice(0, limite));
}

/** Empresas com o e-mail (índice cego + legado). Ver `linhasPorEmail`. */
export const empresasPorEmail = (email, colunas, opcoes) => linhasPorEmail('empresas', email, colunas, opcoes);

/** Usuários com o e-mail (só pelo índice cego). Ver `linhasPorEmail`. */
export const usuariosPorEmail = (email, colunas, opcoes) => linhasPorEmail('usuarios', email, colunas, opcoes);

/**
 * E-mail já usado no sistema (sem diferenciar maiúsculas): por algum usuário ou por alguma empresa (o e-mail de contato
 * de uma empresa é o do proprietário; também cobre a janela da migração, quando a empresa ainda não tem usuário).
 * `exceto`: `{ empresa, usuario }` que não contam (troca do e-mail do proprietário pendente de um cliente).
 */
export async function emailEmUso(email, exceto = {}) {
  const [usuarios, empresas] = await Promise.all([
    usuariosPorEmail(email, 'id', { limite: 3 }),
    empresasPorEmail(email, 'uuid', { limite: 3, legado: 'ilike' }),
  ]);
  return usuarios.some((u) => u.id !== exceto.usuario) || empresas.some((e) => e.uuid !== exceto.empresa);
}
