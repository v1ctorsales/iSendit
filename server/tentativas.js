import { indiceEmail, indiceIp } from './cripto.js';
import { env } from './env.js';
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
const DIA = 24 * 60 * MIN;
const IA_MINUTO = { max: 5, janela_s: MIN };
/** Mensagens por dia por cliente, sem IA_LIMITE_DIA_CLIENTE. O total sem IA_LIMITE_DIA depende do provedor. */
const IA_DIA_CLIENTE = 20;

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

/** Conta em todas as chaves. Acima do limite de alguma: `{ segundos, estourouAgora }`; senão, null. */
async function registrar(limites) {
  const { data, error } = await supabase.rpc('registrar_tentativas', { p_limites: limites });
  if (error) throw falhaNoBanco('Erro ao contar as tentativas', error);
  if (!data?.bloqueado) return null;
  return { segundos: Number(data.segundos) || 1, estourouAgora: Boolean(data.estourou_agora?.length) };
}

/**
 * Conta a tentativa. Acima do limite: 429 `muitas_tentativas` com `{ segundos }`, sem conferir a senha. `aoEstourar`
 * roda uma vez por janela, na chamada que passou do limite.
 */
export async function contarTentativa({ rotulo, limites }, aoEstourar) {
  const bloqueio = await registrar(limites);
  if (!bloqueio) return;
  // Uma vez por janela, sem a chave.
  if (bloqueio.estourouAgora) {
    console.warn(`[tentativas] limite atingido (${rotulo})`);
    await aoEstourar?.();
  }
  const { segundos } = bloqueio;
  throw new HttpError(
    429,
    'conta.muitasTentativas',
    'muitas_tentativas',
    { minutos: Math.ceil(segundos / 60) },
    { segundos }
  );
}

const limiteDoDia = (variavel, padrao) => (/^\d+$/.test(env[variavel] ?? '') ? Number(env[variavel]) : padrao);

/** Conta uma chamada no limite do iSendIt inteiro. Sozinha, é a segunda chamada da mesma mensagem. Devolve se ainda cabe. */
export async function haCotaDaIa(provedor) {
  const max = limiteDoDia('IA_LIMITE_DIA', provedor.limiteDia);
  const geral = await registrar([{ chave: 'ia-dia:geral', max, janela_s: DIA }]);
  if (geral?.estourouAgora) console.warn('[tentativas] limite atingido (ia-dia:geral)');
  return !geral;
}

/**
 * Conta uma mensagem do Pedir com IA: por usuário e por cliente (429 `ia_limite`, com `segundos`) e só depois no iSendIt
 * inteiro (429 `ia_cota`), para quem já está bloqueado não gastar a cota dos outros.
 */
export async function contarUsoDaIa(sessao, provedor) {
  const doCliente = await registrar([
    { chave: `ia-minuto:${sessao.usuario}`, ...IA_MINUTO },
    { chave: `ia-dia:${sessao.sub}`, max: limiteDoDia('IA_LIMITE_DIA_CLIENTE', IA_DIA_CLIENTE), janela_s: DIA },
  ]);
  if (doCliente) {
    const { segundos } = doCliente;
    throw new HttpError(429, 'ia.limite', 'ia_limite', { minutos: Math.ceil(segundos / 60) }, { segundos });
  }
  if (!(await haCotaDaIa(provedor))) throw new HttpError(429, 'ia.cota', 'ia_cota');
}

/** Acertou: libera as chaves. Uma falha aqui só vai para o log (a pessoa acertou a senha). */
export async function liberarTentativas({ rotulo, zerar, devolver }) {
  const { error } = await supabase.rpc('liberar_tentativas', { p_zerar: zerar, p_devolver: devolver });
  if (error) console.error(`[tentativas] ${rotulo}: não liberou (${error.code || 'sem código'})`);
}
