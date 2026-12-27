import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';
import { objetoDoChamado } from '@/lib/inventario';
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
 * mutateAsync({ taskId, status, anterior, comentario? }). O comentário (opcional; obrigatório para aguardando_cliente)
 * entra na conversa do chamado, que também é invalidada.
 */
export function useAtualizarStatus() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const listas = chaves.tarefas(uuid);

  return useMutation({
    mutationFn: ({ taskId, status, comentario }) =>
      api(
        'tasks',
        'updateStatus',
        { taskId, status, ...(comentario ? { comentario } : {}) },
        { fallback: 'app.erros.atualizarStatus' }
      ),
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
    onSuccess: (data, { status }) => {
      // 021: os chamados cancelados em cascata aparecem como Cancelado na hora (as listas e os detalhes voltam do
      // servidor no onSettled).
      for (const c of data?.canceladosEmCascata ?? []) {
        queryClient.setQueriesData({ queryKey: listas }, (lista) =>
          comStatus(lista, c.id, 'cancelado', c.statusAnterior)
        );
        queryClient.setQueryData(chaves.tarefa(uuid, c.id), (d) => (d ? { ...d, status: 'cancelado' } : d));
      }
      toast.success(t('tarefas.statusAlterado', { status: t(getStatus(status).chave) }));
    },
    onSettled: (_data, _error, { taskId, status, anterior }) => {
      queryClient.invalidateQueries({ queryKey: listas });
      // T1 fase 2: concluir, cancelar ou reabrir um objeto muda os chamados que dependem dele (bloqueio, status e
      // eventos): todos os detalhes e conversas em cache. Nos outros casos, só o deste chamado.
      const mexeEmDependentes = ['concluido', 'cancelado'].includes(status) || anterior === 'concluido';
      queryClient.invalidateQueries({
        queryKey: mexeEmDependentes ? chaves.tarefa(uuid) : chaves.tarefa(uuid, taskId),
      });
      queryClient.invalidateQueries({
        queryKey: mexeEmDependentes ? chaves.conversa(uuid) : chaves.conversa(uuid, taskId),
      });
      // Cancelar apaga do inventário o objeto criado pela tarefa (B14).
      if (status === 'cancelado') queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid) });
      // T2: o túnel de um chamado de VPN sai (cancelado) ou muda o selo Pendente (concluído, reaberto).
      if (mexeEmDependentes) queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid) });
    },
  });
}

/** Marca `naoLida` de um chamado em todas as listas em cache (sem esperar a lista recarregar). */
function comNaoLida(lista, taskId, naoLida) {
  if (!lista?.pages) return lista;
  return {
    ...lista,
    pages: lista.pages.map((pagina) => ({
      ...pagina,
      tasks:
        pagina.tasks?.map((t) => (t.id === taskId && t.naoLida !== naoLida ? { ...t, naoLida } : t)) ?? pagina.tasks,
    })),
  };
}

/** Evento novo no fim da página mais recente da conversa (a primeira página do useInfiniteQuery). */
function comEvento(conversa, evento) {
  if (!conversa?.pages?.length) return conversa;
  const [recente, ...resto] = conversa.pages;
  if (recente.eventos?.some((e) => e.id === evento.id)) return conversa;
  return { ...conversa, pages: [{ ...recente, eventos: [...(recente.eventos ?? []), evento] }, ...resto] };
}

/**
 * Envia uma mensagem na conversa. A bolha "enviando" e o "Não enviada · Tentar de novo" ficam no componente (o texto
 * nunca se perde); aqui, no sucesso, o evento entra na conversa em cache e ela é invalidada. Se o servidor mudou o
 * status sozinho (Cliente respondeu aguardando_cliente), listas, contagens e o detalhe também.
 * mutateAsync({ taskId, texto }) → { evento, status, statusMudou }.
 */
export function useEnviarMensagem() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, texto }) =>
      api('tasks', 'enviarMensagem', { taskId, texto }, { fallback: 'tarefas.conversa.erroEnviar' }),
    onSuccess: (data, { taskId }) => {
      if (data?.evento) queryClient.setQueryData(chaves.conversa(uuid, taskId), (c) => comEvento(c, data.evento));
      queryClient.invalidateQueries({ queryKey: chaves.conversa(uuid, taskId) });
      if (data?.statusMudou) {
        queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
        queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid, taskId) });
      }
    },
  });
}

/**
 * A conversa ficou visível (ou chegou mensagem do outro lado com ela aberta): marca como lida no servidor e tira o
 * ponto de "mensagem nova" da linha em cache na hora. mutate(taskId).
 */
export function useMarcarLida() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId) => api('tasks', 'marcarLida', { taskId }, { fallback: 'tarefas.conversa.erro' }),
    onMutate: (taskId) => {
      queryClient.setQueriesData({ queryKey: chaves.tarefas(uuid) }, (lista) => comNaoLida(lista, taskId, false));
    },
  });
}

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
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
      // T1 fase 3: a regra depende de objetos pendentes; os detalhes deles ganham "Chamados que dependem deste".
      if (data?.dependencias?.length) queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid) });
      // O nome acabou de ser pedido: as verificações em cache ("livre") não valem mais.
      queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
    },
    onError: (err, payload) => {
      invalidarRedeSe404(queryClient, uuid, err);
      // T0 fase 2: o servidor recusou pelo inventário ou pelo nome; o que está em cache pode estar velho.
      if (err.code === 'nome_duplicado') queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
      // T1: perfis recusados (localidade reimportada, modo NGFW mudou, perfil proxy): idem.
      // NAT (023): Central NAT mudou ou o VIP é de outra interface: idem.
      const deInventario = [
        'inventario_desatualizado',
        'objeto_inexistente',
        'perfis_indisponiveis',
        'perfil_proxy',
        'nat_indisponivel',
        'vip_interface',
      ];
      if (deInventario.includes(err.code)) {
        queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, payload.localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, payload.localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, payload.localidade) });
      }
    },
  });
}

/**
 * Filha abre um objeto. O objeto já entra no inventário da Pai (origem 'tarefa'), então os objetos da
 * localidade também são invalidados (aparece no autocomplete). mutateAsync(payload) → { message, taskId, numero,
 * bloqueado, dependencias }.
 */
export function useCriarObjeto() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api('tasks', 'createObjeto', payload, { fallback: 'app.erros.enviarObjeto' }),
    onSuccess: (data, payload) => {
      // T1 fase 3: o objeto entra já na lista em cache (com `pendente`), para o painel Novo objeto selecioná-lo na regra
      // com o selo antes de a lista voltar do servidor (invalidada logo abaixo).
      const nome = String(payload.nomeObj ?? '').trim();
      queryClient.setQueryData(chaves.objetos(uuid, payload.localidade), (lista) =>
        Array.isArray(lista) && nome && !lista.some((o) => o.nome === nome)
          ? [
              ...lista,
              objetoDoChamado({
                formType: payload.formType,
                nome,
                ip: payload.ip,
                masc: payload.masc,
                membros: payload.membros,
                macs: payload.macs,
                vip: payload.vip,
                ippool: payload.ippool,
                taskId: data?.taskId,
                numero: data?.numero,
              }),
            ]
          : lista
      );
      queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
      // T1 fase 2: pedir de novo um objeto cancelado religa os chamados que esperavam por ele (dependência e status).
      queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.conversa(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, payload.localidade) });
      // T0 fase 3: o nome acabou de ser pedido (as verificações "livre" em cache não valem mais).
      queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
    },
    onError: (err, payload) => {
      invalidarRedeSe404(queryClient, uuid, err);
      if (err.code === 'nome_duplicado') queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
      // Um membro do grupo (ou a interface do VIP, 023) saiu do inventário (chamado cancelado, nova importação): a lista
      // de sugestões está velha. nat_indisponivel: o Central NAT da localidade mudou.
      if (err.code === 'objeto_inexistente' || err.code === 'nat_indisponivel') {
        queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, payload.localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, payload.localidade) });
        queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, payload.localidade) });
      }
    },
  });
}

/**
 * Pedido de VPN (T2). O túnel entra no inventário na abertura: aparece já na lista de interfaces em cache (com `pendente`),
 * que também é invalidada, para a regra poder usá-lo na hora. mutateAsync(payload) → { message, taskId, numero, bloqueado,
 * dependencias }.
 */
export function useCriarVpn() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const invalidarInventario = (localidade) => {
    queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, localidade) });
    queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, localidade) });
  };
  return useMutation({
    mutationFn: (payload) => api('tasks', 'createVpn', payload, { fallback: 'app.erros.enviarVpn' }),
    onSuccess: (data, { localidade, nome }) => {
      const pendente = { tarefaId: data?.taskId, numero: data?.numero ?? null, status: 'aberto' };
      queryClient.setQueryData(chaves.interfaces(uuid, localidade), (lista) =>
        Array.isArray(lista) && !lista.some((i) => i.nome === nome)
          ? [...lista, { nome, tipo: 'vpn', membros: [], pendente }]
          : lista
      );
      invalidarInventario(localidade);
      queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
      // Pedir de novo uma VPN cancelada religa os chamados que esperavam por ela, como nos objetos.
      queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.conversa(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
    },
    onError: (err, { localidade }) => {
      invalidarRedeSe404(queryClient, uuid, err);
      if (err.code === 'nome_duplicado') queryClient.invalidateQueries({ queryKey: chaves.nomes(uuid) });
      // Recusada pelo inventário (`campos`): o que está em cache pode estar velho.
      if (err.code === 'inventario_desatualizado' || err.campos) {
        queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, localidade) });
        invalidarInventario(localidade);
      }
    },
  });
}

/** Troca o responsável de um chamado em todas as páginas de uma lista em cache (as contagens o servidor refaz). */
function comResponsavel(lista, taskId, responsavel) {
  if (!lista?.pages) return lista;
  return {
    ...lista,
    pages: lista.pages.map((pagina) => ({
      ...pagina,
      tasks: pagina.tasks?.map((t) => (t.id === taskId ? { ...t, responsavel } : t)) ?? pagina.tasks,
    })),
  };
}

/**
 * Define (ou tira) o responsável (015). Otimista: a linha em todas as listas em cache e o detalhe mudam na hora; se
 * falhar, tudo volta (toast). No sucesso, o toast "Responsável alterado." tem **Desfazer** (volta ao anterior com a
 * mesma mutation). Invalida as listas (filtro "Meus"/"Sem" e contagens), o detalhe e a conversa (evento novo).
 *
 * mutate({ taskId, responsavel: { id, nome, lado, voce } | null, anterior, desfazendo? }).
 */
export function useDefinirResponsavel() {
  const { uuid } = useAuth();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const listas = chaves.tarefas(uuid);

  const mutation = useMutation({
    mutationFn: ({ taskId, responsavel }) =>
      api(
        'tasks',
        'setResponsavel',
        { taskId, responsavelId: responsavel?.id ?? null },
        { fallback: 'tarefas.responsavel.erroSalvar' }
      ),
    onMutate: async ({ taskId, responsavel }) => {
      const detalhe = chaves.tarefa(uuid, taskId);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: listas }),
        queryClient.cancelQueries({ queryKey: detalhe }),
      ]);
      const snapshot = {
        listas: queryClient.getQueriesData({ queryKey: listas }),
        detalhe: queryClient.getQueryData(detalhe),
      };
      queryClient.setQueriesData({ queryKey: listas }, (lista) => comResponsavel(lista, taskId, responsavel));
      queryClient.setQueryData(detalhe, (d) => (d ? { ...d, responsavel } : d));
      return snapshot;
    },
    onError: (error, { taskId }, snapshot) => {
      if (snapshot) {
        for (const [chave, dados] of snapshot.listas) queryClient.setQueryData(chave, dados);
        queryClient.setQueryData(chaves.tarefa(uuid, taskId), snapshot.detalhe);
      }
      toast.error(error.message || t('tarefas.responsavel.erroSalvar'));
    },
    onSuccess: (data, vars) => {
      if (!data?.mudou || vars.desfazendo) return;
      toast.success(t('tarefas.responsavel.alterado'), {
        action: {
          label: t('tarefas.responsavel.desfazer'),
          onClick: () =>
            mutation.mutate({
              taskId: vars.taskId,
              responsavel: vars.anterior ?? null,
              anterior: vars.responsavel,
              desfazendo: true,
            }),
        },
      });
    },
    onSettled: (_data, _error, { taskId }) => {
      queryClient.invalidateQueries({ queryKey: listas });
      queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid, taskId) });
      queryClient.invalidateQueries({ queryKey: chaves.conversa(uuid, taskId) });
    },
  });
  return mutation;
}
