/**
 * Fábrica única das chaves do TanStack Query. Toda chave começa com ['empresa', uuid da empresa logada]:
 * trocar de conta muda todas as chaves, então nenhum dado da conta anterior aparece (e o logout ainda
 * limpa o cache inteiro).
 *
 * Prefixos (para invalidar em grupo):
 *   tarefas(uuid)            todas as listas de tarefas (todos os filtros, todas as páginas, com as contagens)
 *   tarefa(uuid)             todos os detalhes de tarefa
 *   interfaces(uuid)         interfaces de todas as localidades
 *   objetos(uuid)            objetos de todas as localidades
 *   conversa(uuid)           as conversas (linha do tempo) de todos os chamados
 *   usuarios(uuid)           os usuários da própria empresa e dos clientes (migration 012)
 */
const raiz = (uuid) => ['empresa', uuid ?? null];

// Exceções públicas (sem empresa logada): o reset de senha e o convite (a chave é o próprio token do link) e a região
// do visitante (account/regiao, para a moeda e o idioma do site).

export const chaves = {
  empresa: raiz,
  reset: (token) => ['publico', 'reset', token],
  convite: (token) => ['publico', 'convite', token],
  regiao: () => ['publico', 'regiao'],
  me: (uuid) => [...raiz(uuid), 'me'],
  // Clientes da Administradora (account/listClientes).
  clientes: (uuid) => [...raiz(uuid), 'clientes'],
  // Usuários (account/listUsuarios): 'propria' = os da empresa logada; senão o uuid do cliente (Administradora).
  usuarios: (uuid, cliente) =>
    cliente === undefined ? [...raiz(uuid), 'usuarios'] : [...raiz(uuid), 'usuarios', cliente ?? 'propria'],

  tarefas: (uuid) => [...raiz(uuid), 'tarefas'],
  listaTarefas: (uuid, { status = null, busca = '', responsavel = null } = {}) => [
    ...raiz(uuid),
    'tarefas',
    { status, busca, responsavel },
  ],
  // Quem o usuário logado pode escolher como responsável de um chamado (tasks/responsaveis, 015).
  responsaveis: (uuid) => [...raiz(uuid), 'responsaveis'],
  tarefa: (uuid, id) => (id === undefined ? [...raiz(uuid), 'tarefa'] : [...raiz(uuid), 'tarefa', Number(id)]),
  // Linha do tempo do chamado (tasks/mensagens), páginas para trás (antesDe).
  conversa: (uuid, id) => (id === undefined ? [...raiz(uuid), 'conversa'] : [...raiz(uuid), 'conversa', Number(id)]),

  localidades: (uuid) => [...raiz(uuid), 'localidades'],
  interfaces: (uuid, localidade) =>
    localidade === undefined ? [...raiz(uuid), 'interfaces'] : [...raiz(uuid), 'interfaces', localidade],
  objetos: (uuid, localidade) =>
    localidade === undefined ? [...raiz(uuid), 'objetos'] : [...raiz(uuid), 'objetos', localidade],
};
