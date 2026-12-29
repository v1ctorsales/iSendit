import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { traduzirAgora } from '@/i18n/nucleo';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/**
 * Escritas dos clientes da Administradora (POST /api/account). O servidor confere cada uuid contra a Administradora
 * do token (404 se não for dela).
 *
 * Invalidação:
 * - criar: entra na lista na hora; clientes e `me` (lista de clientes de Informações e do seletor de localidades);
 * - atualizar: otimista no nome (e no e-mail, se mudou); clientes e `me`;
 * - reenviar convite: clientes (status e data do convite);
 * - ligar ou desligar o Pedir com IA: otimista; clientes (e `me`, se o provedor deixou de existir);
 * - excluir: sai da lista; clientes, `me`, localidades e, com as localidades junto, interfaces, objetos e tarefas.
 */

const atualizarLista = (queryClient, chave, fn) =>
  queryClient.setQueryData(chave, (atual) => (Array.isArray(atual) ? fn(atual) : atual));

/** Erros que a tela mostra no campo (e-mail em uso, e-mail bloqueado, validação): sem toast. */
export const erroDeCampoCliente = (err) =>
  err?.status === 409 || err?.code === 'email_bloqueado' || err?.code === 'validacao';

/**
 * mutateAsync({ nome, nomeResponsavel, email, idioma }) → { cliente, convite: { enviado }, message }. O responsável
 * (012) vira o usuário proprietário do cliente e recebe o convite.
 */
export function useCriarCliente() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const chave = chaves.clientes(uuid);
  return useMutation({
    mutationFn: ({ nome, nomeResponsavel, email, idioma }) =>
      api(
        'account',
        'createCliente',
        { nome, nomeResponsavel, email, idioma },
        { fallback: 'configuracoes.clientes.erros.criar' }
      ),
    onSuccess: (data) => {
      if (data?.cliente) {
        atualizarLista(queryClient, chave, (lista) =>
          [...lista.filter((c) => c.uuid !== data.cliente.uuid), data.cliente].sort((a, b) =>
            (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR', { sensitivity: 'base' })
          )
        );
      }
      queryClient.invalidateQueries({ queryKey: chave });
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
    },
  });
}

/** Otimista. mutateAsync({ uuid, nome?, email? }) → { cliente, convite?, message }. */
export function useAtualizarCliente() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const chave = chaves.clientes(uuid);
  return useMutation({
    mutationFn: ({ uuid: cliente, nome, email }) =>
      api(
        'account',
        'updateCliente',
        { uuid: cliente, ...(nome !== undefined ? { nome } : {}), ...(email !== undefined ? { email } : {}) },
        { fallback: 'configuracoes.clientes.erros.salvar' }
      ),
    onMutate: async ({ uuid: cliente, nome }) => {
      await queryClient.cancelQueries({ queryKey: chave });
      const anterior = queryClient.getQueryData(chave);
      if (nome !== undefined) {
        atualizarLista(queryClient, chave, (lista) => lista.map((c) => (c.uuid === cliente ? { ...c, nome } : c)));
      }
      return { anterior };
    },
    onError: (err, _vars, contexto) => {
      if (contexto?.anterior !== undefined) queryClient.setQueryData(chave, contexto.anterior);
      if (!erroDeCampoCliente(err)) toast.error(err.message || traduzirAgora('configuracoes.clientes.erros.salvar'));
    },
    onSuccess: (data) => {
      if (data?.cliente) {
        atualizarLista(queryClient, chave, (lista) =>
          lista.map((c) => (c.uuid === data.cliente.uuid ? { ...c, ...data.cliente } : c))
        );
      }
    },
    onSettled: (_data, _err, { uuid: cliente }) => {
      queryClient.invalidateQueries({ queryKey: chave });
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      // O e-mail do cliente pendente é o login do proprietário (012).
      queryClient.invalidateQueries({ queryKey: chaves.usuarios(uuid, cliente) });
    },
  });
}

/** mutateAsync(uuidDoCliente) → { convite: { enviado }, message }. 429 traz `segundos`. */
export function useReenviarConvite() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (cliente) =>
      api('account', 'resendConvite', { uuid: cliente }, { fallback: 'configuracoes.clientes.erros.reenviar' }),
    onSettled: (_data, _err, cliente) => {
      queryClient.invalidateQueries({ queryKey: chaves.clientes(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.usuarios(uuid, cliente) });
    },
  });
}

/** Pedir com IA (025). Otimista. mutate({ uuid, ativa }) → { cliente: { uuid, iaAtiva, iaAtivadaEm }, message }. */
export function useDefinirIaDoCliente() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const chave = chaves.clientes(uuid);
  const mudar = (cliente, dados) =>
    atualizarLista(queryClient, chave, (lista) => lista.map((c) => (c.uuid === cliente ? { ...c, ...dados } : c)));
  return useMutation({
    mutationFn: ({ uuid: cliente, ativa }) =>
      api('account', 'setClienteIa', { uuid: cliente, ativa }, { fallback: 'configuracoes.clientes.erros.ia' }),
    onMutate: async ({ uuid: cliente, ativa }) => {
      await queryClient.cancelQueries({ queryKey: chave });
      mudar(cliente, { iaAtiva: ativa });
    },
    onSuccess: (data) => {
      if (data?.cliente) mudar(data.cliente.uuid, data.cliente);
      toast.success(data?.message);
    },
    onError: (err, { uuid: cliente, ativa }) => {
      mudar(cliente, { iaAtiva: !ativa });
      toast.error(err.message || traduzirAgora('configuracoes.clientes.erros.ia'));
      // O provedor saiu do ar desde o último `me`: o interruptor passa a aparecer indisponível.
      if (err.code === 'ia_indisponivel') queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: chave }),
  });
}

/** mutateAsync({ uuid, excluirLocalidades }) → { message, localidadesExcluidas, localidadesSemCliente, … }. */
export function useExcluirCliente() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const chave = chaves.clientes(uuid);
  return useMutation({
    mutationFn: ({ uuid: cliente, excluirLocalidades }) =>
      api(
        'account',
        'deleteCliente',
        { uuid: cliente, excluirLocalidades: Boolean(excluirLocalidades) },
        { fallback: 'configuracoes.clientes.erros.excluir' }
      ),
    onSuccess: (_data, { uuid: cliente, excluirLocalidades }) => {
      atualizarLista(queryClient, chave, (lista) => lista.filter((c) => c.uuid !== cliente));
      queryClient.invalidateQueries({ queryKey: chave });
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.localidades(uuid) });
      queryClient.removeQueries({ queryKey: chaves.usuarios(uuid, cliente) });
      if (excluirLocalidades) {
        queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid) });
        queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid) });
      }
    },
  });
}
