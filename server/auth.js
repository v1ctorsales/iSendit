import jwt from 'jsonwebtoken';
import { env } from './env.js';

const ALG = 'HS256';
const SESSAO_EXPIRA_EM = '8h';
const RESET_EXPIRA_EM = '30m';

/** Papel a partir da coluna `empresas.destinataria`. */
export const papelDe = (empresa) => (empresa?.destinataria === true ? 'pai' : 'filha');

/**
 * Token de sessão. `sub` = uuid da empresa, `pai` = uuid da Pai (só para Filha).
 * `purpose: 'session'` impede que ele seja aceito em qualquer outro lugar.
 */
export function assinarSessao(empresa) {
  return jwt.sign(
    {
      sub: empresa.uuid,
      papel: papelDe(empresa),
      pai: empresa.empresaPai_uuid || null,
      purpose: 'session',
    },
    env.JWT_SECRET,
    { algorithm: ALG, expiresIn: SESSAO_EXPIRA_EM }
  );
}

/** Devolve `{ sub, papel, pai }` ou `null` (expirado, assinatura errada, sem purpose de sessão). */
export function verificarSessao(token) {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: [ALG] });
    if (p?.purpose !== 'session' || typeof p.sub !== 'string' || !['pai', 'filha'].includes(p.papel)) return null;
    return { sub: p.sub, papel: p.papel, pai: p.pai || null };
  } catch {
    return null;
  }
}

/*
 * Token de reset de senha (corrige S6).
 * Assinado com JWT_SECRET + hash ATUAL da senha: quando a senha muda, o hash muda e todo link
 * emitido antes deixa de valer (uso único sem tabela nova). Um token de sessão nunca passa aqui,
 * porque foi assinado só com JWT_SECRET e não tem purpose 'reset'.
 */
const segredoReset = (senhaHash) => `${env.JWT_SECRET}${senhaHash}`;

export function assinarReset({ uuid, senhaHash }) {
  return jwt.sign({ sub: uuid, purpose: 'reset' }, segredoReset(senhaHash), {
    algorithm: ALG,
    expiresIn: RESET_EXPIRA_EM,
  });
}

/**
 * Verifica o token de reset. `buscarHash(uuid)` devolve o hash atual da senha (ou null).
 * Devolve o uuid da empresa ou `null`.
 */
export async function verificarReset(token, buscarHash) {
  const decodificado = jwt.decode(token);
  if (!decodificado || decodificado.purpose !== 'reset' || typeof decodificado.sub !== 'string') return null;
  const senhaHash = await buscarHash(decodificado.sub);
  if (!senhaHash) return null;
  try {
    const p = jwt.verify(token, segredoReset(senhaHash), { algorithms: [ALG] });
    return p.purpose === 'reset' && p.sub === decodificado.sub ? p.sub : null;
  } catch {
    return null;
  }
}
