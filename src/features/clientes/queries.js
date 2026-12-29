import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

const CINCO_MINUTOS = 5 * 60_000;

/**
 * Clientes da Administradora (account/listClientes), por nome:
 * [{ uuid, nome, email, status: 'ativo'|'pendente'|'expirado'|'nao_enviado', conviteEnviadoEm, localidades: [nome],
 *    usuarios, iaAtiva, iaAtivadaEm }].
 * Só a Administradora chama (o servidor devolve 403 para o cliente).
 */
export function useClientes({ enabled = true } = {}) {
  const { uuid, role } = useAuth();
  return useQuery({
    queryKey: chaves.clientes(uuid),
    queryFn: ({ signal }) =>
      api('account', 'listClientes', {}, { fallback: 'configuracoes.clientes.erros.listar', signal }).then((data) =>
        Array.isArray(data) ? data : []
      ),
    enabled: enabled && Boolean(uuid) && role === 'pai',
    staleTime: CINCO_MINUTOS,
  });
}
