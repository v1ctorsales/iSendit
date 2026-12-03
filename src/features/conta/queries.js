import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

const CINCO_MINUTOS = 5 * 60_000;

/**
 * account/me normalizado: { propria: { nome, email }, filhas: [], pai: { nome, email } | null, idioma }.
 * `idioma`: 'pt-BR' | 'en' | null (automático); `undefined` se o servidor ainda não manda o campo.
 */
function normalizar(data) {
  return {
    propria: { nome: data?.nome, email: data?.email },
    filhas: Array.isArray(data?.filhas) ? data.filhas : [],
    pai: data?.pai || null,
    idioma: data && 'idioma' in data ? (data.idioma ?? null) : undefined,
  };
}

/**
 * Dados da empresa logada (account/me). Também é a verificação da sessão: o AppShell chama este hook, o
 * app abre na hora com a sessão do localStorage e, se o token não vale mais, o 401 dispara `auth:expired`
 * (src/lib/api.js) e o AuthContext faz logout.
 */
export function useMe() {
  const { uuid } = useAuth();
  return useQuery({
    queryKey: chaves.me(uuid),
    queryFn: ({ signal }) => api('account', 'me', {}, { fallback: 'app.erros.buscarEmpresa', signal }).then(normalizar),
    enabled: Boolean(uuid),
    staleTime: CINCO_MINUTOS,
  });
}
