import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/** Fluxos públicos de senha (sem sessão; `auth: false`). */

/** "Esqueci minha senha": a API sempre responde a mesma mensagem, exista o e-mail ou não. mutateAsync(email). */
export function useEsqueciSenha() {
  return useMutation({
    mutationFn: (email) => api('account', 'forgotPassword', { email }, { auth: false }),
  });
}

/**
 * O link de redefinição ainda vale? `data` = true/false. Sem cache entre visitas (`gcTime: 0`): o token é de uso
 * único, e a resposta de ontem não diz nada sobre hoje. Falha de rede ou 5xx repete (retry padrão); o resto é "inválido".
 */
export function useValidarReset(token) {
  return useQuery({
    queryKey: chaves.reset(token),
    queryFn: ({ signal }) =>
      api('account', 'validateResetToken', { token }, { auth: false, signal }).then((data) => Boolean(data?.valid)),
    enabled: Boolean(token),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** Grava a nova senha com o token do link. mutateAsync({ token, newPassword }). */
export function useNovaSenha() {
  return useMutation({
    mutationFn: ({ token, newPassword }) =>
      api('account', 'setNewPassword', { token, newPassword }, { auth: false, fallback: 'Erro ao redefinir a senha.' }),
  });
}
