import { HttpError } from './http.js';
import { falhaNoBanco, supabase } from './supabase.js';

/**
 * Acesso a uma localidade (migration 008: cada localidade pertence a uma Filha, `localidades.filha_uuid`). Um lugar só.
 *
 * - Pai: não consulta nada. Cada ação da Pai já filtra por `empresa = sessao.sub` (ou a função SQL confere).
 * - Filha: a localidade da Pai tem que ser dela (`filha_uuid = sessao.sub`). Sem acesso e "não existe" dão a mesma
 *   resposta (404 nao_encontrada): a Filha não descobre localidades de outra Filha.
 *
 * Sempre a partir do token (`sub`, `pai`); a permissão é lida do banco a cada chamada, então trocar a Filha de uma
 * localidade vale na hora, mesmo com um token antigo. Devolve o id da localidade (só para a Filha).
 */
export async function exigirLocalidade(sessao, nome) {
  if (sessao.papel === 'pai') return;
  if (!sessao.pai) throw new HttpError(403, 'empresa.semPai', 'sem_pai');
  const { data, error } = await supabase
    .from('localidades')
    .select('id')
    .eq('empresa', sessao.pai)
    .eq('nome', nome)
    .eq('filha_uuid', sessao.sub)
    .limit(1);
  if (error) throw falhaNoBanco('Erro ao conferir o acesso à localidade', error);
  if (!data?.length) throw new HttpError(404, 'rede.localidadeNaoEncontrada', 'nao_encontrada');
  return data[0].id;
}
