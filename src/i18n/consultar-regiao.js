import { api } from '@/lib/api';
import { queryClient } from '@/lib/query-client';
import { chaves } from '@/lib/query-keys';

/**
 * account/regiao pelo TanStack Query (fetchQuery: uma requisição, resultado em cache na sessão).
 * Módulo carregado com import() pelo useRegiaoDoServidor, para não pesar no pacote inicial da landing.
 * Devolve o país ('BR', 'US'…) ou null.
 */
export function consultarRegiao() {
  return queryClient.fetchQuery({
    queryKey: chaves.regiao(),
    queryFn: ({ signal }) =>
      api('account', 'regiao', {}, { auth: false, signal }).then((resposta) => resposta?.pais ?? null),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  });
}
