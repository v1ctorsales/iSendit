import { HttpError } from './http.js';

/**
 * Empresa dona dos dados de rede (localidades, interfaces, objetos): a própria Pai,
 * ou a Pai da Filha logada. Sempre a partir da sessão (token), nunca do body.
 */
export function empresaDona(sessao) {
  if (sessao.papel === 'pai') return sessao.sub;
  if (!sessao.pai) throw new HttpError(403, 'Sua empresa não está vinculada a uma empresa Pai.', 'sem_pai');
  return sessao.pai;
}
