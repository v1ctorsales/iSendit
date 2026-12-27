import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { traduzirAgora } from '@/i18n/nucleo';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/**
 * Escritas dos usuários (POST /api/account, migration 012). `clienteUuid` = usuários de um cliente (Administradora);
 * sem ele, os da empresa logada. O servidor confere tudo contra a empresa do token (404 se não for dela).
 *
 * Invalidação: a lista de usuários daquela empresa; `clientes` e `me` quando é de um cliente (a contagem "N usuários"
 * e o status do cliente, que é o do proprietário). A troca de perfil é otimista.
 */

const corpo = (clienteUuid, resto) => (clienteUuid ? { clienteUuid, ...resto } : resto);
const atualizarLista = (queryClient, chave, fn) =>
  queryClient.setQueryData(chave, (atual) => (Array.isArray(atual) ? fn(atual) : atual));

/** Erros que a tela mostra no campo (e-mail em uso, limite de usuários, validação): sem toast. */
export const erroDeCampoUsuario = (err) =>
  err?.status === 409 || err?.code === 'limite_usuarios' || err?.code === 'validacao';

function useInvalidar(clienteUuid) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: chaves.usuarios(uuid, clienteUuid ?? null) });
    if (clienteUuid) {
      queryClient.invalidateQueries({ queryKey: chaves.clientes(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
    }
  };
}

/** mutateAsync({ nome, email, perfil, idioma }) → { usuario, convite: { enviado }, message }. */
export function useCriarUsuario(clienteUuid) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const invalidar = useInvalidar(clienteUuid);
  return useMutation({
    mutationFn: ({ nome, email, perfil, idioma }) =>
      api('account', 'createUsuario', corpo(clienteUuid, { nome, email, perfil, idioma }), {
        fallback: 'configuracoes.usuarios.erros.criar',
      }),
    onSuccess: (data) => {
      if (data?.usuario) {
        atualizarLista(queryClient, chaves.usuarios(uuid, clienteUuid ?? null), (lista) => [
          ...lista.filter((u) => u.id !== data.usuario.id),
          data.usuario,
        ]);
      }
      invalidar();
    },
  });
}

/** Otimista. mutateAsync({ id, perfil?, nome? }) → { usuario, message }. */
export function useAtualizarUsuario(clienteUuid) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const invalidar = useInvalidar(clienteUuid);
  const chave = chaves.usuarios(uuid, clienteUuid ?? null);
  return useMutation({
    mutationFn: ({ id, perfil, nome }) =>
      api(
        'account',
        'updateUsuario',
        corpo(clienteUuid, {
          id,
          ...(perfil !== undefined ? { perfil } : {}),
          ...(nome !== undefined ? { nome } : {}),
        }),
        { fallback: 'configuracoes.usuarios.erros.salvar' }
      ),
    onMutate: async ({ id, perfil, nome }) => {
      await queryClient.cancelQueries({ queryKey: chave });
      const anterior = queryClient.getQueryData(chave);
      atualizarLista(queryClient, chave, (lista) =>
        lista.map((u) =>
          u.id === id
            ? { ...u, ...(perfil !== undefined ? { perfil } : {}), ...(nome !== undefined ? { nome } : {}) }
            : u
        )
      );
      return { anterior };
    },
    onError: (err, _vars, contexto) => {
      if (contexto?.anterior !== undefined) queryClient.setQueryData(chave, contexto.anterior);
      if (!erroDeCampoUsuario(err)) toast.error(err.message || traduzirAgora('configuracoes.usuarios.erros.salvar'));
    },
    onSuccess: (data) => {
      if (data?.usuario) {
        atualizarLista(queryClient, chave, (lista) =>
          lista.map((u) => (u.id === data.usuario.id ? { ...u, ...data.usuario } : u))
        );
      }
    },
    onSettled: invalidar,
  });
}

/** mutateAsync(id) → { convite: { enviado }, message }. 429 traz `segundos`. */
export function useReenviarConviteUsuario(clienteUuid) {
  const invalidar = useInvalidar(clienteUuid);
  return useMutation({
    mutationFn: (id) =>
      api('account', 'resendConviteUsuario', corpo(clienteUuid, { id }), {
        fallback: 'configuracoes.usuarios.erros.reenviar',
      }),
    onSettled: invalidar,
  });
}

/** mutateAsync(id) → { message }. Sai da lista na hora. */
export function useRemoverUsuario(clienteUuid) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const invalidar = useInvalidar(clienteUuid);
  return useMutation({
    mutationFn: (id) =>
      api('account', 'deleteUsuario', corpo(clienteUuid, { id }), { fallback: 'configuracoes.usuarios.erros.remover' }),
    onSuccess: (_data, id) => {
      atualizarLista(queryClient, chaves.usuarios(uuid, clienteUuid ?? null), (lista) =>
        lista.filter((u) => u.id !== id)
      );
      invalidar();
    },
  });
}

/** Desliga a verificação em duas etapas de outra pessoa (022). mutateAsync(id) → { message }. */
export function useDesligarMfaUsuario(clienteUuid) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const invalidar = useInvalidar(clienteUuid);
  return useMutation({
    mutationFn: (id) =>
      api('account', 'mfaResetUsuario', corpo(clienteUuid, { id }), {
        fallback: 'configuracoes.usuarios.erros.desligarMfa',
      }),
    onSuccess: (_data, id) => {
      atualizarLista(queryClient, chaves.usuarios(uuid, clienteUuid ?? null), (lista) =>
        lista.map((u) => (u.id === id ? { ...u, mfaAtiva: false } : u))
      );
    },
    onSettled: invalidar,
  });
}
