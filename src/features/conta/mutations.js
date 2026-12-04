import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/** Fluxos públicos de senha (sem sessão; `auth: false`) e preferências da empresa logada. */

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
      api('account', 'setNewPassword', { token, newPassword }, { auth: false, fallback: 'comum.erros.generico' }),
  });
}

/**
 * O convite ainda vale? `data` = { valid: true, nome, email, administradora, idioma } ou { valid: false }.
 * Mesmas regras do reset: sem cache entre visitas, falha de rede ou 5xx repete, o resto é "inválido".
 */
export function useValidarConvite(token) {
  return useQuery({
    queryKey: chaves.convite(token),
    queryFn: ({ signal }) =>
      api('account', 'validateConvite', { token }, { auth: false, signal }).then((data) =>
        data?.valid ? data : { valid: false }
      ),
    enabled: Boolean(token),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** Cria a senha do convite. mutateAsync({ token, newPassword }) → resposta no formato do login. */
export function useAceitarConvite() {
  return useMutation({
    mutationFn: ({ token, newPassword }) =>
      api('account', 'acceptConvite', { token, newPassword }, { auth: false, fallback: 'auth.convite.erroPadrao' }),
  });
}

/**
 * Preferências da empresa logada (hoje só o idioma: 'pt-BR' | 'en' | null = automático). mutate(idioma).
 * Vale para todos que entram com este login e para os e-mails que a empresa recebe. A tela troca de idioma
 * sem recarregar e o toast já sai no idioma novo.
 */
export function useAtualizarPreferencias() {
  const { uuid, setIdiomaDaEmpresa } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (idioma) =>
      api('account', 'updatePreferencias', { idioma }, { fallback: 'app.erros.salvarPreferencias' }),
    onSuccess: async (data) => {
      // `me` primeiro: o AppShell sincroniza o idioma pelo `me` e não pode ver o valor antigo.
      queryClient.setQueryData(chaves.me(uuid), (me) => (me ? { ...me, idioma: data.idioma ?? null } : me));
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      const tNovo = await setIdiomaDaEmpresa(data.idioma ?? null);
      toast.success(tNovo('configuracoes.preferencias.salvo'));
    },
    onError: (error) => {
      toast.error(error.message || t('app.erros.salvarPreferencias'));
    },
  });
}

/**
 * Avisos por e-mail de mensagens nos chamados (empresas.email_mensagens). mutate(boolean). Otimista no `me`: o Switch
 * muda na hora e volta se a API falhar (toast).
 */
export function useAtualizarEmailMensagens() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (emailMensagens) =>
      api('account', 'updatePreferencias', { emailMensagens }, { fallback: 'app.erros.salvarPreferencias' }),
    onMutate: async (emailMensagens) => {
      await queryClient.cancelQueries({ queryKey: chaves.me(uuid) });
      const anterior = queryClient.getQueryData(chaves.me(uuid));
      queryClient.setQueryData(chaves.me(uuid), (me) => (me ? { ...me, emailMensagens } : me));
      return { anterior };
    },
    onSuccess: (data) => {
      toast.success(
        t(
          data?.emailMensagens === false
            ? 'configuracoes.preferencias.emailMensagensDesligado'
            : 'configuracoes.preferencias.emailMensagensLigado'
        )
      );
    },
    onError: (error, _valor, contexto) => {
      if (contexto?.anterior) queryClient.setQueryData(chaves.me(uuid), contexto.anterior);
      toast.error(error.message || t('app.erros.salvarPreferencias'));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: chaves.me(uuid) }),
  });
}
