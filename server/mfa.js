import { createHash, randomBytes } from 'node:crypto';
import { avisarSeguranca } from './avisos-seguranca.js';
import { registrarEvento } from './eventos-seguranca.js';
import { HttpError } from './http.js';
import { falhaNoBanco, supabase } from './supabase.js';
import { contarTentativa, limitesDaMfa } from './tentativas.js';
import { base32, passoDoCodigo } from './totp.js';

/*
 * Verificação em duas etapas (migration 022): conferência do código do app (TOTP) ou de recuperação, usada pelo login
 * (`loginMfa`) e pelas ações da aba Segurança. Segredo, código e desafio nunca vão para o log nem para uma resposta (o
 * segredo só sai na de `mfaIniciar`).
 */

export const TOTAL_CODIGOS = 10;
/** Tamanho máximo aceito do que a pessoa digita (com espaços e hífens). */
export const CODIGO_MAX = 40;

export const codigoInvalido = () => new HttpError(400, 'conta.mfaCodigoInvalido', 'mfa_codigo_invalido');
export const mfaInativa = () => new HttpError(409, 'conta.mfaInativa', 'mfa_inativa');

/**
 * O que a pessoa digitou, sem espaços e hífens e em maiúsculas: 6 dígitos = `totp`; 16 caracteres base32 =
 * `recuperacao`; o resto = null. Espelho no front: src/lib/mfa.js.
 */
export function normalizarCodigo(texto) {
  const valor = String(texto ?? '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  if (/^\d{6}$/.test(valor)) return { tipo: 'totp', valor };
  if (/^[A-Z2-7]{16}$/.test(valor)) return { tipo: 'recuperacao', valor };
  return null;
}

/** O id entra no hash: o mesmo código em duas pessoas teria hashes diferentes. 80 bits aleatórios: não precisa de bcrypt. */
export const hashDoCodigo = (usuarioId, codigo) => createHash('sha256').update(`${usuarioId}:${codigo}`).digest('hex');

/** 10 códigos de recuperação novos: `codigos` (XXXX-XXXX-XXXX-XXXX, mostrados uma vez) e `hashes` (o que vai para o banco). */
export function gerarCodigos(usuarioId) {
  const puros = Array.from({ length: TOTAL_CODIGOS }, () => base32(randomBytes(10)));
  return {
    codigos: puros.map((c) => c.match(/.{4}/g).join('-')),
    hashes: puros.map((c) => hashDoCodigo(usuarioId, c)),
  };
}

/** Endereço que o app autenticador lê do QR code (desenhado no navegador). */
export const enderecoOtpauth = (email, segredo) =>
  `otpauth://totp/iSendIt:${encodeURIComponent(email)}?secret=${segredo}&issuer=iSendIt&algorithm=SHA1&digits=6&period=30`;

/** Quantos códigos de recuperação a pessoa ainda pode usar. */
export async function codigosRestantes(usuarioId) {
  const { count, error } = await supabase
    .from('usuario_mfa_codigos')
    .select('id', { count: 'exact', head: true })
    .eq('usuario_id', usuarioId)
    .is('usado_em', null);
  if (error) throw falhaNoBanco('Erro ao contar os códigos de recuperação', error);
  return count ?? 0;
}

/**
 * Conta uma tentativa de código (5 em 15 min e 20 em 24 h por pessoa). Ao passar de um limite: evento `mfa_bloqueio` e,
 * no login (`avisar`), o e-mail "alguém acertou a sua senha": quem chega aqui já acertou a senha.
 */
export async function contarTentativaMfa({ usuario, req, idioma, avisar = false }) {
  const limites = limitesDaMfa(usuario);
  await contarTentativa(limites, () =>
    Promise.all([
      registrarEvento({ usuario, tipo: 'mfa_bloqueio', req }),
      ...(avisar ? [avisarSeguranca({ usuario, req, idioma, aviso: 'mfaBloqueio' })] : []),
    ])
  );
  return limites;
}

/** Um código do app só vale uma vez: o passo aceito é gravado, e só um passo mais novo passa depois. */
async function gastarPasso(usuario, passo) {
  const { data, error } = await supabase
    .from('usuarios')
    .update({ mfa_ultimo_passo: passo })
    .eq('id', usuario.id)
    .eq('mfa_ativado_em', usuario.mfa_ativado_em)
    .or(`mfa_ultimo_passo.is.null,mfa_ultimo_passo.lt.${passo}`)
    .select('id');
  if (error) throw falhaNoBanco('Erro ao gravar o código usado', error);
  if (data?.length !== 1) throw new HttpError(400, 'conta.mfaCodigoUsado', 'mfa_codigo_usado');
}

async function gastarRecuperacao(usuario, codigo) {
  const { data, error } = await supabase
    .from('usuario_mfa_codigos')
    .update({ usado_em: new Date().toISOString() })
    .eq('usuario_id', usuario.id)
    .eq('codigo_hash', hashDoCodigo(usuario.id, codigo))
    .is('usado_em', null)
    .select('id');
  if (error) throw falhaNoBanco('Erro ao usar o código de recuperação', error);
  if (data?.length !== 1) throw codigoInvalido();
}

/**
 * Confere e GASTA o código de quem tem a verificação ativa. `usuario`: `{ id, mfa_segredo (decifrado), mfa_ativado_em }`.
 * Devolve 'totp' ou 'recuperacao'; senão lança 400. Conte a tentativa antes (`contarTentativaMfa`).
 */
export async function gastarCodigo(usuario, texto) {
  const codigo = normalizarCodigo(texto);
  if (!codigo) throw codigoInvalido();
  if (codigo.tipo === 'recuperacao') {
    await gastarRecuperacao(usuario, codigo.valor);
    return codigo.tipo;
  }
  const passo = passoDoCodigo(usuario.mfa_segredo, codigo.valor);
  if (passo === null) throw codigoInvalido();
  await gastarPasso(usuario, passo);
  return codigo.tipo;
}

/** Código de recuperação usado: evento e e-mail com quantos restam. */
export async function registrarRecuperacaoUsada({ usuario, req, idioma, restantes }) {
  await Promise.all([
    registrarEvento({ usuario, tipo: 'mfa_codigo_recuperacao', req }),
    avisarSeguranca({ usuario, req, idioma, aviso: 'mfaRecuperacao', vars: { n: String(restantes) } }),
  ]);
}
