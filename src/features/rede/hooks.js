import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/** Interfaces que o FortiGate sempre aceita e que o formulário antigo oferecia antes das importadas. */
export const INTERFACES_EXTRAS = [{ nome: 'any' }, { nome: 'virtual-wan-link' }];

/** Dados de rede mudam pouco e toda escrita deste app invalida o que mudou: 5 min de cache fresco. */
export const STALE_REDE = 5 * 60_000;

const EMPTY = [];
const lista = (body) => (Array.isArray(body) ? body : []);

/** Definições das consultas (usadas pelos hooks e pelo prefetch). */
export const consultas = {
  localidades: (uuid) => ({
    queryKey: chaves.localidades(uuid),
    queryFn: ({ signal }) =>
      api('localidades', 'list', {}, { fallback: 'app.erros.buscarLocalidades', signal }).then(lista),
    staleTime: STALE_REDE,
  }),
  interfaces: (uuid, localidade) => ({
    queryKey: chaves.interfaces(uuid, localidade),
    queryFn: ({ signal }) =>
      api('interfaces', 'list', { localidade }, { fallback: 'app.erros.buscarInterfaces', signal }).then(lista),
    staleTime: STALE_REDE,
  }),
  objetos: (uuid, localidade) => ({
    queryKey: chaves.objetos(uuid, localidade),
    queryFn: ({ signal }) =>
      api('objetos', 'list', { localidade }, { fallback: 'app.erros.buscarObjetos', signal }).then(lista),
    staleTime: STALE_REDE,
  }),
};

/**
 * Mesma interface que as telas já usavam: { data, loading, error (texto), reload }.
 * Com outra chave (outra localidade), `data` volta a [] e `loading` a true até a resposta.
 */
function useLista(definicao, enabled) {
  const q = useQuery({ ...definicao, enabled });
  const reload = q.refetch;
  return {
    data: q.data ?? EMPTY,
    loading: enabled && q.data === undefined && !q.error,
    error: q.data === undefined && q.error ? q.error.message : null,
    reload: useCallback(() => reload(), [reload]),
  };
}

/** Localidades da empresa dona (a Pai, ou a Pai da Filha logada; o servidor decide pelo token): [{ nome }]. */
export function useLocalidades() {
  const { uuid } = useAuth();
  return useLista(consultas.localidades(uuid), Boolean(uuid));
}

/** Interfaces cadastradas na localidade, sem as extras (tela de Configurações): [{ nome, created_at? }]. */
export function useInterfacesCadastradas(localidade) {
  const { uuid } = useAuth();
  return useLista(consultas.interfaces(uuid, localidade || ''), Boolean(uuid && localidade));
}

/** Interfaces da localidade, com `any` e `virtual-wan-link` no início (formulários): [{ nome, created_at? }]. */
export function useInterfaces(localidade) {
  const result = useInterfacesCadastradas(localidade);
  const ready = Boolean(localidade) && !result.loading && !result.error;
  const data = useMemo(() => (ready ? [...INTERFACES_EXTRAS, ...result.data] : EMPTY), [ready, result.data]);
  return { ...result, data };
}

/** Objetos (address/addrgrp) da localidade: [{ nome, info }]. */
export function useObjetos(localidade) {
  const { uuid } = useAuth();
  return useLista(consultas.objetos(uuid, localidade || ''), Boolean(uuid && localidade));
}

/**
 * Prefetch das interfaces e/ou objetos de uma localidade (ao passar o mouse ou focar uma opção do seletor).
 * Respeita o staleTime: com o cache fresco, não faz requisição.
 */
export function usePrefetchLocalidade({ interfaces = true, objetos = true } = {}) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useCallback(
    (localidade) => {
      if (!uuid || !localidade) return;
      if (interfaces) queryClient.prefetchQuery(consultas.interfaces(uuid, localidade));
      if (objetos) queryClient.prefetchQuery(consultas.objetos(uuid, localidade));
    },
    [uuid, queryClient, interfaces, objetos]
  );
}
