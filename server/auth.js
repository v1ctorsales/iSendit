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
 * Tokens de senha: reset (corrige S6) e convite de cliente.
 * Assinados com JWT_SECRET + hash ATUAL da senha: quando a senha muda, o hash muda e todo link emitido antes
 * deixa de valer (uso único sem tabela nova). No convite, reenviar troca a senha aleatória da conta pendente,
 * então o link anterior morre junto. Um token de sessão nunca passa aqui (assinado só com JWT_SECRET, sem o
 * purpose), e um purpose nunca vale no lugar do outro.
 */
export const CONVITE_EXPIRA_DIAS = 7;
const PURPOSES = { reset: RESET_EXPIRA_EM, convite: `${CONVITE_EXPIRA_DIAS}d` };

const segredoSenha = (senhaHash) => `${env.JWT_SECRET}${senhaHash}`;

/** `purpose`: 'reset' (30 min) ou 'convite' (7 dias). `expiresIn` só para testes. */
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

/** Devolve o uuid da empresa ou `null` (comportamento de antes). */
export async function verificarReset(token, buscarHash) {
  return (await verificarTokenSenha(token, 'reset', buscarHash))?.uuid ?? null;
}

export const assinarConvite = ({ uuid, senhaHash, expiresIn }) =>
  assinarTokenSenha({ uuid, senhaHash, purpose: 'convite', expiresIn });
