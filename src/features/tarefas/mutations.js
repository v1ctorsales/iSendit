import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';
import { useI18n } from '@/i18n';
import { getStatus } from './constants';

/** Troca o status de uma tarefa em todas as páginas de uma lista em cache (e ajusta as contagens). */
function comStatus(lista, taskId, status, anterior) {
  if (!lista?.pages) return lista;
  return {
    ...lista,
    pages: lista.pages.map((pagina) => {
      const tasks = pagina.tasks?.map((t) => (t.id === taskId ? { ...t, status } : t)) ?? pagina.tasks;
      let counts = pagina.counts;
      if (counts && anterior && anterior !== status && counts[anterior] !== undefined) {
        counts = { ...counts, [anterior]: Math.max(0, counts[anterior] - 1), [status]: (counts[status] ?? 0) + 1 };
      }
      return { ...pagina, tasks, counts };
    }),
  };
}

/**
 * Pai muda o status. Atualização otimista: a linha muda na hora em todas as listas em cache (todos os
 * filtros e páginas), as contagens dos chips e o detalhe aberto também. Se a API falhar, tudo volta ao
 * que era e aparece um toast. No fim, as listas são invalidadas (contagens e filtros refeitos no servidor).
 *
 * mutate({ taskId, status, anterior }).
 */
export function useAtualizarStatus() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const listas = chaves.tarefas(uuid);

  return useMutation({
    mutationFn: ({ taskId, status }) =>
      api('tasks', 'updateStatus', { taskId, status }, { fallback: 'app.erros.atualizarStatus' }),
    onMutate: async ({ taskId, status, anterior }) => {
      const detalhe = chaves.tarefa(uuid, taskId);
      // Uma resposta antiga em voo não pode sobrescrever a mudança otimista.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: listas }),
        queryClient.cancelQueries({ queryKey: detalhe }),
      ]);
      const snapshot = {
        listas: queryClient.getQueriesData({ queryKey: listas }),
        detalhe: queryClient.getQueryData(detalhe),
      };
      queryClient.setQueriesData({ queryKey: listas }, (lista) => comStatus(lista, taskId, status, anterior));
      queryClient.setQueryData(detalhe, (t) => (t ? { ...t, status } : t));
      return snapshot;
    },
    onError: (error, { taskId }, snapshot) => {
      if (snapshot) {
        for (const [chave, dados] of snapshot.listas) queryClient.setQueryData(chave, dados);
        queryClient.setQueryData(chaves.tarefa(uuid, taskId), snapshot.detalhe);
      }
      console.error('Erro ao atualizar o status:', error);
      toast.error(error.message || t('app.erros.atualizarStatus'), {
        description: t('tarefas.statusVoltou'),
      });
    },
    onSuccess: (_data, { status }) => {
      toast.success(t('tarefas.statusAlterado', { status: t(getStatus(status).chave) }));
    },
    onSettled: (_data, _error, { taskId, status }) => {
      queryClient.invalidateQueries({ queryKey: listas });
      queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid, taskId) });
      // Cancelar apaga do inventário o objeto criado pela tarefa (B14).
      if (status === 'cancelado') queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid) });
    },
  });
}

/** Filha abre uma regra. A lista de tarefas enviadas é invalidada. mutateAsync(payload) → { message, taskId }. */
/**
 * 404 ao criar regra ou objeto = a localidade deixou de ser da Filha (a Pai trocou a Filha com o
 * formulário aberto). A lista de localidades e os dados de rede em cache estão velhos: invalida tudo de rede.
 */
function invalidarRedeSe404(queryClient, uuid, err) {
  if (err?.status !== 404) return;
  queryClient.invalidateQueries({ queryKey: chaves.localidades(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid) });
}

export function useCriarRegra() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api('tasks', 'createRegra', payload, { fallback: 'app.erros.enviarRegra' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) }),
    onError: (err) => invalidarRedeSe404(queryClient, uuid, err),
  });
}

/**
 * Filha abre um objeto. O objeto já entra no inventário da Pai (origem 'tarefa'), então os objetos da
 * localidade também são invalidados (aparece no autocomplete). mutateAsync(payload) → { message, taskId }.
 */
export function useCriarObjeto() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api('tasks', 'createObjeto', payload, { fallback: 'app.erros.enviarObjeto' }),
    onSuccess: (_data, payload) => {
      queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, payload.localidade) });
    },
    onError: (err) => invalidarRedeSe404(queryClient, uuid, err),
  });
}
