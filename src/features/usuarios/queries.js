import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

const CINCO_MINUTOS = 5 * 60_000;

/**
 * Usuários (account/listUsuarios, migration 012), proprietário primeiro:
 * [{ id, nome, email, perfil: 'admin'|'analista', dono, status: 'ativo'|'pendente'|'expirado'|'nao_enviado',
 *    conviteEnviadoEm, ultimoAcessoEm, voce }].
 * Sem `clienteUuid`: os da empresa logada. Com: os de um cliente (só a Administradora; o servidor confere).
 * Só Admin chama (o servidor devolve 403 para o Analista).
 */
export function useUsuarios(clienteUuid, { enabled = true } = {}) {
  const { uuid, isAdmin } = useAuth();
  return useQuery({
    queryKey: chaves.usuarios(uuid, clienteUuid ?? null),
    queryFn: ({ signal }) =>
      api('account', 'listUsuarios', clienteUuid ? { clienteUuid } : {}, {
        fallback: 'configuracoes.usuarios.erros.listar',
        signal,
      }).then((data) => (Array.isArray(data) ? data : [])),
    enabled: enabled && Boolean(uuid) && isAdmin,
    staleTime: CINCO_MINUTOS,
  });
}
