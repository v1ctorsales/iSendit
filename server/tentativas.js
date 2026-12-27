import { indiceEmail, indiceIp } from './cripto.js';
import { HttpError } from './http.js';
import { ipDaRequisicao } from './requisicao.js';
import { falhaNoBanco, supabase } from './supabase.js';

/*
 * Limite de tentativas (migration 022, `tentativas_acesso`). A tentativa é contada ANTES de conferir a senha
 * (`registrar_tentativas`), então pedidos simultâneos não passam do limite; acertar libera (`liberar_tentativas`).
 * As chaves usam os índices cegos (HMAC) do e-mail e do IP ou o id do usuário: nunca o valor em claro, nunca no log.
 */

const MIN = 60;
const LOGIN = { max: 10, janela_s: 15 * MIN };
const LOGIN_EMAIL = { max: 100, janela_s: 60 * MIN };
const LOGIN_IP = { max: 60, janela_s: 15 * MIN };
const SENHA_ATUAL = { max: 10, janela_s: 15 * MIN };
const MFA = { max: 5, janela_s: 15 * MIN };
const MFA_DIA = { max: 20, janela_s: 24 * 60 * MIN };

/** Limites do login. `zerar`: chaves da pessoa; `devolver`: a do IP, que é de todo mundo naquela rede (só erros contam). */
export function limitesDoLogin(email, req) {
  const ip = ipDaRequisicao(req);
  const hashEmail = indiceEmail(email);
  const hashIp = ip ? indiceIp(ip) : null;
  const daPessoa = [
    { chave: `login:${hashEmail}:${hashIp ?? 'sem-ip'}`, ...LOGIN },
    { chave: `login-email:${hashEmail}`, ...LOGIN_EMAIL },
  ];
  const doIp = hashIp ? [{ chave: `login-ip:${hashIp}`, ...LOGIN_IP }] : [];
  return {
    rotulo: 'login',
    limites: [...daPessoa, ...doIp],
    zerar: daPessoa.map((l) => l.chave),
    devolver: doIp.map((l) => l.chave),
  };
}

/** Limite da conferência da senha atual (troca de senha). */
export function limitesDaSenhaAtual(usuarioId) {
  const chave = `senha-atual:${usuarioId}`;
  return { rotulo: 'senha-atual', limites: [{ chave, ...SENHA_ATUAL }], zerar: [chave], devolver: [] };
}

/** Limites do código da verificação em duas etapas, os mesmos no login e nas ações da aba Segurança. */
export function limitesDaMfa(usuarioId) {
  const limites = [
    { chave: `mfa:${usuarioId}`, ...MFA },
    { chave: `mfa-dia:${usuarioId}`, ...MFA_DIA },
  ];
  return { rotulo: 'mfa', limites, zerar: limites.map((l) => l.chave), devolver: [] };
}

/**
 * Conta a tentativa. Acima do limite: 429 `muitas_tentativas` com `{ segundos }`, sem conferir a senha. `aoEstourar`
 * roda uma vez por janela, na chamada que passou do limite.
 */
export async function contarTentativa({ rotulo, limites }, aoEstourar) {
  const { data, error } = await supabase.rpc('registrar_tentativas', { p_limites: limites });
  if (error) throw falhaNoBanco('Erro ao contar as tentativas', error);
  if (!data?.bloqueado) return;
  // Uma vez por janela, sem a chave.
  if (data.estourou_agora?.length) {
    console.warn(`[tentativas] limite atingido (${rotulo})`);
    await aoEstourar?.();
  }
  const segundos = Number(data.segundos) || 1;
  throw new HttpError(
    429,
    'conta.muitasTentativas',
    'muitas_tentativas',
    { minutos: Math.ceil(segundos / 60) },
    { segundos }
  );
}

/** Acertou: libera as chaves. Uma falha aqui só vai para o log (a pessoa acertou a senha). */
export async function liberarTentativas({ rotulo, zerar, devolver }) {
  const { error } = await supabase.rpc('liberar_tentativas', { p_zerar: zerar, p_devolver: devolver });
  if (error) console.error(`[tentativas] ${rotulo}: não liberou (${error.code || 'sem código'})`);
}
