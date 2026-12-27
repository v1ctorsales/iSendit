import jwt from 'jsonwebtoken';
import { env } from './env.js';

const ALG = 'HS256';
const SESSAO_EXPIRA_EM = '8h';
const RESET_EXPIRA_EM = '30m';
const MFA_EXPIRA_EM = '5m';

/** Papel a partir da coluna `empresas.destinataria`. */
export const papelDe = (empresa) => (empresa?.destinataria === true ? 'pai' : 'filha');

/** Perfis de usuário (migration 012). */
export const PERFIS = ['admin', 'analista'];

/**
 * Token de sessão (migration 012). `sub` = uuid da EMPRESA (as ações filtram por ele, como antes), `usr` = id do
 * usuário, `perfil`, `v` = `usuarios.sessao_versao` (trocar a senha derruba as outras sessões), `papel` e `pai` (uuid da
 * Administradora, só para cliente). `purpose: 'session'` impede que ele seja aceito em qualquer outro lugar.
 * Papel, pai e perfil são relidos do banco a cada requisição (server/sessao.js): o token só diz QUEM é.
 */
export function assinarSessao({ usuario, empresa }) {
  return jwt.sign(
    {
      sub: empresa.uuid,
      usr: usuario.id,
      perfil: usuario.perfil,
      v: usuario.sessao_versao ?? 1,
      papel: papelDe(empresa),
      pai: empresa.empresaPai_uuid || null,
      purpose: 'session',
    },
    env.JWT_SECRET,
    { algorithm: ALG, expiresIn: SESSAO_EXPIRA_EM }
  );
}

/**
 * Devolve `{ sub, usr, perfil, v, papel, pai }` ou `null` (expirado, assinatura errada, sem purpose de sessão, ou do
 * formato antigo, sem `usr`: depois do deploy da 012 todo mundo entra de novo).
 */
export function verificarSessao(token) {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: [ALG] });
    if (p?.purpose !== 'session' || typeof p.sub !== 'string' || !['pai', 'filha'].includes(p.papel)) return null;
    if (typeof p.usr !== 'string' || !p.usr || !Number.isInteger(p.v) || !PERFIS.includes(p.perfil)) return null;
    return { sub: p.sub, usr: p.usr, perfil: p.perfil, v: p.v, papel: p.papel, pai: p.pai || null };
  } catch {
    return null;
  }
}

/*
 * Tokens de senha: reset (corrige S6) e convite. Desde a 012, `sub` = id do USUÁRIO e o segredo usa o hash da senha
 * do usuário (`usuarios.senha`). Os usuários migrados têm `id = empresas.uuid` e a mesma senha: os links enviados antes
 * do deploy continuam valendo.
 * Assinados com JWT_SECRET + hash ATUAL da senha: quando a senha muda, o hash muda e todo link emitido antes
 * deixa de valer (uso único sem tabela nova). No convite, reenviar troca a senha aleatória da conta pendente,
 * então o link anterior morre junto. Um token de sessão nunca passa aqui (assinado só com JWT_SECRET, sem o
 * purpose), e um purpose nunca vale no lugar do outro.
 */
export const CONVITE_EXPIRA_DIAS = 7;
const PURPOSES = { reset: RESET_EXPIRA_EM, convite: `${CONVITE_EXPIRA_DIAS}d`, mfa: MFA_EXPIRA_EM };

const segredoSenha = (senhaHash) => `${env.JWT_SECRET}${senhaHash}`;

/** `purpose`: 'reset' (30 min), 'convite' (7 dias) ou 'mfa' (5 min). `expiresIn` só para testes. */
export function assinarTokenSenha({ uuid, senhaHash, purpose, expiresIn }) {
  if (!PURPOSES[purpose]) throw new Error(`purpose desconhecido: ${purpose}`);
  return jwt.sign({ sub: uuid, purpose }, segredoSenha(senhaHash), {
    algorithm: ALG,
    expiresIn: expiresIn ?? PURPOSES[purpose],
  });
}

/**
 * Verifica um token de senha do `purpose` pedido. `buscarHash(uuid)` devolve o hash atual da senha (ou null).
 * Devolve `{ uuid, senhaHash }` (o hash que assinou o token, para o update atômico) ou `null`.
 */
export async function verificarTokenSenha(token, purpose, buscarHash) {
  const decodificado = jwt.decode(token);
  if (!decodificado || decodificado.purpose !== purpose || typeof decodificado.sub !== 'string') return null;
  const senhaHash = await buscarHash(decodificado.sub);
  if (!senhaHash) return null;
  try {
    const p = jwt.verify(token, segredoSenha(senhaHash), { algorithms: [ALG] });
    return p.purpose === purpose && p.sub === decodificado.sub ? { uuid: p.sub, senhaHash } : null;
  } catch {
    return null;
  }
}

export const assinarReset = ({ uuid, senhaHash }) => assinarTokenSenha({ uuid, senhaHash, purpose: 'reset' });

/** Devolve o id do usuário ou `null`. */
export async function verificarReset(token, buscarHash) {
  return (await verificarTokenSenha(token, 'reset', buscarHash))?.uuid ?? null;
}

export const assinarConvite = ({ uuid, senhaHash, expiresIn }) =>
  assinarTokenSenha({ uuid, senhaHash, purpose: 'convite', expiresIn });

/**
 * Desafio da verificação em duas etapas (022): prova que a senha acabou de ser conferida e só serve para `loginMfa`. Como
 * os outros, morre quando a senha muda.
 */
export const assinarDesafio = ({ uuid, senhaHash, expiresIn }) =>
  assinarTokenSenha({ uuid, senhaHash, purpose: 'mfa', expiresIn });
