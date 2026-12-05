import { estadoDaConta } from './conta.js';
import { HttpError } from './http.js';
import { falhaNoBanco, supabase } from './supabase.js';

/**
 * Carrega o usuário da sessão do banco (migration 012, RPC `sessao_usuario`: usuário + empresa numa consulta só) e
 * sobrescreve `papel`, `pai` e `perfil` do token com os valores do banco. Assim, remover um usuário, trocar o perfil ou
 * trocar a senha vale na hora, sem esperar o token de 8 h expirar.
 *
 * 401 `sessao_invalida` se: o usuário não existe (removido, ou o cliente foi excluído), o convite dele ainda está
 * pendente, a `sessao_versao` mudou (senha trocada) ou a empresa dele não é o `sub` do token.
 *
 * Devolve a sessão das ações: `{ sub, papel, pai, perfil, usuario, nomeUsuario, dono, conta }` (`sub` = uuid da
 * empresa; `conta` = o estado da conta da Administradora, migration 013, server/conta.js).
 */
export async function carregarSessao(token) {
  const { data, error } = await supabase.rpc('sessao_usuario', { p_usuario: token.usr });
  if (error) throw falhaNoBanco('Erro ao carregar a sessão', error);
  const u = data;
  const invalida = () => new HttpError(401, 'http.sessaoInvalida', 'sessao_invalida');
  if (!u || u.convite_pendente === true) throw invalida();
  if (String(u.empresa) !== token.sub) throw invalida();
  if (Number(u.sessao_versao) !== token.v) throw invalida();
  const papel = u.destinataria === true ? 'pai' : 'filha';
  return {
    sub: token.sub,
    papel,
    pai: u.destinataria === true ? null : u.empresa_pai || null,
    perfil: u.perfil,
    usuario: String(u.usuario),
    nomeUsuario: u.nome ?? null,
    dono: u.dono === true,
    conta: estadoDaConta(u.conta, papel),
  };
}
