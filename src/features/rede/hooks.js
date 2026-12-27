import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/**
 * Interface que o FortiGate sempre aceita, oferecida antes das importadas. T0 fase 2: `virtual-wan-link` deixou de
 * ser oferecida sempre (só funciona com o SD-WAN ligado): aparece se veio da importação ou foi cadastrada.
 */
export const INTERFACES_EXTRAS = [{ nome: 'any', tipo: 'interface', membros: [] }];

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
  inventario: (uuid, localidade) => ({
    queryKey: chaves.inventario(uuid, localidade),
    queryFn: ({ signal }) =>
      api('localidades', 'inventarioStatus', { localidade }, { fallback: 'app.erros.buscarInventario', signal }),
    staleTime: STALE_REDE,
  }),
};

/**
 * Mesma interface que as telas já usavam: { data, loading, error (texto), reload }.
 * Com outra chave (outra localidade), `data` volta a [] e `loading` a true até a resposta.
 */
function useLista(definicao, enabled, opcoes) {
  const q = useQuery({ ...definicao, ...opcoes, enabled });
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

/**
 * Interfaces cadastradas na localidade, sem as extras (tela de Configurações): [{ nome, tipo, membros }]
 * (`tipo`: 'interface' | 'zona' | 'sdwan' | 'vpn'; `membros`: as interfaces da zona, [] nas comuns; T0). 024: `detalhes`
 * nas zonas SD-WAN (`{ "<membro>": { alias, ip, tunel } }`) e `pendente` no túnel de chamado não concluído.
 */
export function useInterfacesCadastradas(localidade) {
  const { uuid } = useAuth();
  return useLista(consultas.interfaces(uuid, localidade || ''), Boolean(uuid && localidade));
}

/** Interfaces da localidade, com `any` no início (formulários): [{ nome, tipo, membros }]. */
export function useInterfaces(localidade) {
  const result = useInterfacesCadastradas(localidade);
  const ready = Boolean(localidade) && !result.loading && !result.error;
  const data = useMemo(() => {
    if (!ready) return EMPTY;
    const cadastradas = new Set(result.data.map((i) => i.nome));
    return [...INTERFACES_EXTRAS.filter((i) => !cadastradas.has(i.nome)), ...result.data];
  }, [ready, result.data]);
  return { ...result, data };
}

/**
 * Inventário da localidade (T0): [{ nome, info, categoria }] (endereços, grupos, serviços, usuários e grupos).
 * `opcoes`: extras do useQuery (o formulário de regra usa `refetchOnWindowFocus: 'always'`: o objeto pedido em outra
 * aba aparece ao voltar).
 */
export function useObjetos(localidade, opcoes) {
  const { uuid } = useAuth();
  return useLista(consultas.objetos(uuid, localidade || ''), Boolean(uuid && localidade), opcoes);
}

/**
 * Situação do inventário da localidade (T0): `{ importadoEm, temServicos, temRegrasNomes }` ou undefined enquanto carrega.
 */
export function useInventarioStatus(localidade, opcoes) {
  const { uuid } = useAuth();
  return useQuery({ ...consultas.inventario(uuid, localidade || ''), ...opcoes, enabled: Boolean(uuid && localidade) });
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
