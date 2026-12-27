import { useCallback, useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { traduzirAgora } from '@/i18n/nucleo';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

/**
 * Leituras de tarefas (POST /api/tasks). O servidor escolhe recebidas (Pai) ou enviadas (Filha) pelo
 * papel do token; o front nunca manda uuid.
 */

/** Pai: a primeira página volta sozinha a cada 60 s (só com a aba visível), para tarefas novas aparecerem. */
const INTERVALO_PAI = 60_000;

/**
 * Lista paginada no servidor (keyset): `{ status, busca }` são filtros do servidor. Cada página é
 * `{ tasks, nextCursor, counts? }`; `counts` (para os chips) vem só na primeira e ignora os filtros.
 * `placeholderData: keepPreviousData`: ao trocar filtro/busca, a lista anterior fica na tela até a nova chegar.
 *
 * O refetch automático da Pai só roda enquanto há uma página carregada: depois de "Carregar mais",
 * refazer todas as páginas a cada minuto não vale a pena (o foco na janela e o botão Atualizar continuam).
 */
export function useTarefas({ status = null, busca = '', responsavel = null } = {}) {
  const { uuid, role } = useAuth();
  const filtros = { status: status || null, busca: busca || '', responsavel: responsavel || null };
  return useInfiniteQuery({
    queryKey: chaves.listaTarefas(uuid, filtros),
    queryFn: ({ pageParam, signal }) =>
      api(
        'tasks',
        'list',
        {
          ...(filtros.status ? { status: filtros.status } : {}),
          ...(filtros.busca ? { busca: filtros.busca } : {}),
          ...(filtros.responsavel ? { responsavel: filtros.responsavel } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { fallback: 'app.erros.buscarTarefas', signal }
      ),
    initialPageParam: null,
    getNextPageParam: (ultima) => ultima?.nextCursor ?? undefined,
    enabled: Boolean(uuid),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (role === 'pai' && (query.state.data?.pages.length ?? 0) <= 1 ? INTERVALO_PAI : false),
    refetchIntervalInBackground: false,
  });
}

/**
 * Quem o usuário logado pode escolher como responsável (015): os usuários ativos da Administradora, ou os Admins ativos
 * do cliente. `enabled` = só quem pode definir (Administradora e Admin do cliente). 5 min.
 */
export function useResponsaveis({ enabled = true } = {}) {
  const { uuid } = useAuth();
  return useQuery({
    queryKey: chaves.responsaveis(uuid),
    queryFn: ({ signal }) =>
      api('tasks', 'responsaveis', {}, { fallback: 'tarefas.responsavel.erroLista', signal }).then((d) =>
        Array.isArray(d) ? d : []
      ),
    enabled: enabled && Boolean(uuid),
    staleTime: 5 * 60_000,
  });
}

const consultaTarefa = (uuid, id) => ({
  queryKey: chaves.tarefa(uuid, id),
  queryFn: async ({ signal }) => {
    const data = await api('tasks', 'get', { taskId: id }, { fallback: 'app.erros.buscarTarefa', signal });
    if (!data?.task) throw new Error(traduzirAgora('app.erros.tarefaNaoEncontrada'));
    return data.task;
  },
});

/**
 * Detalhe da tarefa. `resumo` (a linha da lista) entra como placeholderData: o painel abre na hora com
 * nome, status e data, e os campos completos (e o script, para a Pai) chegam depois (`isPlaceholderData`).
 */
export function useTarefa(id, resumo, { enabled = true } = {}) {
  const { uuid } = useAuth();
  const ativo = enabled && Boolean(uuid) && id !== undefined && id !== null;
  return useQuery({
    ...consultaTarefa(uuid, id ?? 0),
    enabled: ativo,
    placeholderData: resumo && resumo.id === id ? resumo : undefined,
  });
}

/** Conversa aberta: volta sozinha a cada 15 s (só com a aba do navegador visível). */
const INTERVALO_CONVERSA = 15_000;

/**
 * Linha do tempo do chamado (tasks/mensagens). Páginas PARA TRÁS: a primeira é a dos 100 eventos mais recentes e cada
 * página seguinte (`fetchNextPage`, "Carregar anteriores") pede os anteriores com `antesDe` = id do evento mais antigo.
 * `eventos` devolve tudo em ordem crescente, sem repetir.
 */
export function useConversa(taskId, { enabled = true } = {}) {
  const { uuid } = useAuth();
  const ativo = enabled && Boolean(uuid) && taskId !== undefined && taskId !== null;
  const query = useInfiniteQuery({
    queryKey: chaves.conversa(uuid, taskId ?? 0),
    queryFn: ({ pageParam, signal }) =>
      api(
        'tasks',
        'mensagens',
        { taskId, ...(pageParam ? { antesDe: pageParam } : {}) },
        { fallback: 'tarefas.conversa.erro', signal }
      ),
    initialPageParam: null,
    getNextPageParam: (pagina) => (pagina?.maisAntigos ? (pagina.eventos?.[0]?.id ?? undefined) : undefined),
    enabled: ativo,
    staleTime: 0,
    refetchInterval: ativo ? INTERVALO_CONVERSA : false,
    refetchIntervalInBackground: false,
  });
  const paginas = query.data?.pages;
  const eventos = useMemo(() => {
    const porId = new Map();
    for (const pagina of [...(paginas ?? [])].reverse()) {
      for (const e of pagina.eventos ?? []) porId.set(e.id, e);
    }
    return [...porId.values()].sort((a, b) => a.id - b.id);
  }, [paginas]);
  return { ...query, eventos };
}

/** Prefetch do detalhe ao passar o mouse ou focar uma linha (nada se o cache estiver fresco). */
export function usePrefetchTarefa() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useCallback(
    (id) => {
      if (!uuid || id === undefined || id === null) return;
      queryClient.prefetchQuery(consultaTarefa(uuid, id));
    },
    [uuid, queryClient]
  );
}

/**
 * O nome está livre na localidade? (T0 fase 2, `tasks/verificarNome`, só a Filha). Pergunta 300 ms depois da última
 * tecla. `espaco`: 'regra' (a fase 3 usa 'endereco' e 'servico'). Devolve `{ verificando, livre, motivo }`
 * (`livre` undefined enquanto não há resposta para o nome atual; erro = não bloqueia, o servidor confere no envio).
 */
export function useVerificarNome({ localidade, espaco, nome, gerarRegras }) {
  const { uuid } = useAuth();
  const atual = String(nome ?? '').trim();
  const debounced = useDebouncedValue(atual, 300);
  const pronto = Boolean(uuid && localidade && debounced) && debounced === atual;
  const q = useQuery({
    queryKey: chaves.nomes(uuid, localidade, espaco, debounced, gerarRegras === false ? 'sem-regras' : undefined),
    queryFn: ({ signal }) =>
      api(
        'tasks',
        'verificarNome',
        { localidade, espaco, nome: debounced, ...(gerarRegras === undefined ? {} : { gerarRegras }) },
        { fallback: 'app.erros.verificarNome', signal }
      ),
    enabled: pronto,
    staleTime: 30_000,
    retry: false,
  });
  return {
    verificando: Boolean(atual && localidade) && (!pronto || q.isFetching),
    livre: pronto && q.data ? q.data.livre : undefined,
    motivo: pronto && q.data ? q.data.motivo : undefined,
  };
}
