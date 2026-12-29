import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/** Apelidos da localidade (tasks/listarApelidosIa): `[{ id, tipo, termo, alvo, existe }]`. Só busca com a lista aberta. */
export function useApelidosIa(localidade, { enabled = true } = {}) {
  const { uuid } = useAuth();
  return useQuery({
    queryKey: chaves.apelidosIa(uuid, localidade || ''),
    queryFn: ({ signal }) =>
      api('tasks', 'listarApelidosIa', { localidade }, { fallback: 'app.erros.buscarApelidos', signal }),
    enabled: Boolean(uuid && localidade && enabled),
  });
}
