import { QueryClient } from '@tanstack/react-query';

/** Repete só falha de rede (status 0) e 5xx, no máximo 2 vezes. 4xx é resposta definitiva (validação, 401, 404...). */
export function deveRepetir(tentativas, erro) {
  const status = erro?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) return false;
  return tentativas < 2;
}

/**
 * Cliente único do TanStack Query. É um módulo (e não só um contexto) para o AuthContext poder limpar o
 * cache no logout e na sessão expirada antes de navegar, sem depender da ordem dos providers.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: deveRepetir,
    },
    mutations: {
      retry: false,
    },
  },
});
