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
 * Cadastro de Administradora pelo site (013). mutateAsync({ empresa, nome, email, idioma, site, abertoHa }) →
 * `{ message }`, sempre a mesma (não revela se o e-mail existe). 429 `limite_cadastros` = muitos cadastros agora.
 */
export function useCadastrar() {
  return useMutation({
    mutationFn: (dados) => api('account', 'signup', dados, { auth: false, fallback: 'auth.cadastro.erroPadrao' }),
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

/**
 * Cria a senha do convite. mutateAsync({ token, newPassword, nome? }) → resposta no formato do login. `nome` só quando
 * o convite pede (`precisaNome`: o proprietário migrado ainda sem nome).
 */
export function useAceitarConvite() {
  return useMutation({
    mutationFn: ({ token, newPassword, nome }) =>
      api(
        'account',
        'acceptConvite',
        { token, newPassword, ...(nome ? { nome } : {}) },
        { auth: false, fallback: 'auth.convite.erroPadrao' }
      ),
  });
}

/**
 * Idioma da pessoa logada ('pt-BR' | 'en' | null = automático; preferência do usuário desde a 012). mutate(idioma).
 * Vale para a tela e para os e-mails que ela recebe. A tela troca de idioma sem recarregar e o toast já sai no idioma
 * novo.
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
 * Um aviso por e-mail da pessoa logada (usuarios.email_mensagens | email_tarefas, 012). `campo` = 'emailMensagens' |
 * 'emailTarefas'; mutate(boolean). Otimista no `me`: o Switch muda na hora e volta se a API falhar (toast).
 */
function useAtualizarAviso(campo) {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (valor) =>
      api('account', 'updatePreferencias', { [campo]: valor }, { fallback: 'app.erros.salvarPreferencias' }),
    onMutate: async (valor) => {
      await queryClient.cancelQueries({ queryKey: chaves.me(uuid) });
      const anterior = queryClient.getQueryData(chaves.me(uuid));
      queryClient.setQueryData(chaves.me(uuid), (me) => (me ? { ...me, [campo]: valor } : me));
      return { anterior };
    },
    onSuccess: (data) => {
      toast.success(
        t(
          data?.[campo] === false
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

/** Avisos de mensagens nos chamados (todos). */
export const useAtualizarEmailMensagens = () => useAtualizarAviso('emailMensagens');
/** Avisos de chamado novo (usuários da Administradora). */
export const useAtualizarEmailTarefas = () => useAtualizarAviso('emailTarefas');

/**
 * O próprio nome (account/updateMeusDados, qualquer perfil). mutateAsync(nome). Atualiza a sessão (o nome aparece nas
 * conversas), o `me` e as listas de usuários.
 */
export function useAtualizarMeusDados() {
  const { uuid, atualizarUsuario } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (nome) => api('account', 'updateMeusDados', { nome }, { fallback: 'app.erros.salvarDados' }),
    onSuccess: (data) => {
      const nome = data?.usuario?.nome ?? null;
      atualizarUsuario({ nome });
      queryClient.setQueryData(chaves.me(uuid), (me) =>
        me?.usuario ? { ...me, usuario: { ...me.usuario, nome } } : me
      );
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.usuarios(uuid) });
    },
  });
}

/** O token novo entra ANTES de qualquer consulta: com o antigo, a releitura levaria 401 e deslogaria. */
function useAoTrocarToken() {
  const { uuid, trocarToken } = useAuth();
  const queryClient = useQueryClient();
  return (data) => {
    trocarToken(data?.token);
    queryClient.invalidateQueries({ queryKey: chaves.atividade(uuid) });
  };
}

/**
 * Troca a própria senha (account/changePassword). mutateAsync({ senhaAtual, novaSenha }). As outras sessões da pessoa
 * caem (o servidor incrementa a versão); esta continua com o token novo da resposta. Senha atual errada = erro 400
 * `senha_atual_incorreta` (o formulário mostra no campo).
 */
export function useTrocarSenha() {
  const aoTrocarToken = useAoTrocarToken();
  return useMutation({
    mutationFn: ({ senhaAtual, novaSenha }) =>
      api('account', 'changePassword', { senhaAtual, novaSenha }, { fallback: 'app.erros.trocarSenha' }),
    onSuccess: aoTrocarToken,
  });
}

/**
 * Sai de todas as outras sessões da pessoa (account/encerrarOutrasSessoes, 022). mutate(); esta continua com o token
 * novo da resposta.
 */
export function useEncerrarOutrasSessoes() {
  const aoTrocarToken = useAoTrocarToken();
  return useMutation({
    mutationFn: () => api('account', 'encerrarOutrasSessoes', {}, { fallback: 'app.erros.encerrarSessoes' }),
    onSuccess: aoTrocarToken,
  });
}

/* Verificação em duas etapas (022). `gcTime: 0` e o `reset()` dos diálogos: segredo e códigos não ficam na memória. */

/** Depois de ligar ou desligar: token novo primeiro, o `me` na hora (a notificação do menu) e o resto relido. */
function useAoMudarMfa() {
  const { uuid } = useAuth();
  const aoTrocarToken = useAoTrocarToken();
  const queryClient = useQueryClient();
  return (data, mfa) => {
    aoTrocarToken(data);
    queryClient.setQueryData(chaves.me(uuid), (me) => (me?.usuario ? { ...me, usuario: { ...me.usuario, mfa } } : me));
    queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
    queryClient.invalidateQueries({ queryKey: chaves.usuarios(uuid) });
  };
}

/** Outra aba mudou o estado da verificação (409): relê o `me`. */
function useAoFalharMfa() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return (error) => {
    if (error?.status === 409) queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
  };
}

/** mutateAsync(senha) → { segredo, otpauth }. Ainda não liga nada. */
export function useMfaIniciar() {
  const onError = useAoFalharMfa();
  return useMutation({
    mutationFn: (senha) => api('account', 'mfaIniciar', { senha }, { fallback: 'app.erros.mfa' }),
    onError,
    gcTime: 0,
  });
}

/** mutateAsync(codigo) → { codigos, token }. Liga a verificação; as outras sessões da pessoa caem. */
export function useMfaConfirmar() {
  const aoMudar = useAoMudarMfa();
  const onError = useAoFalharMfa();
  return useMutation({
    mutationFn: (codigo) => api('account', 'mfaConfirmar', { codigo }, { fallback: 'app.erros.mfa' }),
    onSuccess: (data) =>
      aoMudar(data, {
        ativa: true,
        ativadaEm: new Date().toISOString(),
        codigosRestantes: data?.codigos?.length ?? 0,
      }),
    onError,
    gcTime: 0,
  });
}

/** mutateAsync({ senha, codigo }) → { token }. Desliga; as outras sessões caem. */
export function useMfaDesativar() {
  const aoMudar = useAoMudarMfa();
  const onError = useAoFalharMfa();
  return useMutation({
    mutationFn: ({ senha, codigo }) => api('account', 'mfaDesativar', { senha, codigo }, { fallback: 'app.erros.mfa' }),
    onSuccess: (data) => aoMudar(data, { ativa: false, ativadaEm: null, codigosRestantes: 0 }),
    onError,
    gcTime: 0,
  });
}

/** mutateAsync({ senha, codigo }) → { codigos }. Os códigos de recuperação antigos deixam de valer. */
export function useMfaNovosCodigos() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const onError = useAoFalharMfa();
  return useMutation({
    mutationFn: ({ senha, codigo }) =>
      api('account', 'mfaNovosCodigos', { senha, codigo }, { fallback: 'app.erros.mfa' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.atividade(uuid) });
    },
    onError,
    gcTime: 0,
  });
}
