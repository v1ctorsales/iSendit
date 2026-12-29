import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/**
 * Uma mensagem do Pedir com IA. mutateAsync({ localidade, conversaId?, mensagem, formularioIntocado }) ou, para reler a
 * conversa como outro tipo, { localidade, conversaId, interpretarComo } → a resposta de `tasks.conversarIa`. O
 * erro aparece na conversa (sem toast). Aqui, só o que ele diz sobre o cache: desligaram o recurso (`me`), a localidade
 * saiu ou precisa ser reimportada.
 */
export function useConversarIa() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ conversaId, ...pedido }) =>
      api(
        'tasks',
        'conversarIa',
        { ...pedido, ...(conversaId ? { conversaId } : {}) },
        { fallback: 'app.erros.conversarIa' }
      ),
    onError: (err, { localidade }) => {
      if (err.code === 'ia_desativada') queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      if (err.status === 404) queryClient.invalidateQueries({ queryKey: chaves.localidades(uuid) });
      if (err.code === 'inventario_desatualizado') {
        queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, localidade) });
      }
    },
  });
}

/** Lembrar um termo. mutateAsync({ localidade, tipo, termo, alvo }). Falha: toast. */
export function useSalvarApelido() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (apelido) => api('tasks', 'salvarApelidoIa', apelido, { fallback: 'app.erros.salvarApelido' }),
    onSuccess: (_data, { localidade }) =>
      queryClient.invalidateQueries({ queryKey: chaves.apelidosIa(uuid, localidade) }),
    onError: (err) => toast.error(err.message || t('app.erros.salvarApelido')),
  });
}

/** Excluir um apelido. mutate({ localidade, id }). Sai da lista na hora do sucesso. */
export function useExcluirApelido() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ localidade, id }) =>
      api('tasks', 'excluirApelidoIa', { localidade, id }, { fallback: 'app.erros.excluirApelido' }),
    onSuccess: (_data, { localidade, id }) =>
      queryClient.setQueryData(chaves.apelidosIa(uuid, localidade), (lista) => lista?.filter((a) => a.id !== id)),
    onError: (err) => toast.error(err.message || t('app.erros.excluirApelido')),
    onSettled: (_d, _e, { localidade }) =>
      queryClient.invalidateQueries({ queryKey: chaves.apelidosIa(uuid, localidade) }),
  });
}
