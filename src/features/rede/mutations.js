import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { chaves } from '@/lib/query-keys';

/**
 * Escritas de localidades e interfaces (POST /api/localidades e /api/interfaces) como mutations do
 * TanStack Query. A empresa vem do token no servidor; o front só manda nomes.
 * Erros lançam Error com `status` (409 = nome duplicado, 404 = não existe mais).
 *
 * Invalidação (o que cada escrita muda no servidor):
 * - localidade criada: a lista de localidades;
 * - localidade renomeada ou excluída: localidades, interfaces e objetos daquela localidade (nome antigo e
 *   novo) e as tarefas (renomear_localidade muda `tasks.localidade`);
 * - interface criada, renomeada ou excluída: as interfaces da localidade;
 * - import: interfaces e objetos da localidade.
 * Nas listas, o resultado entra no cache na hora (setQueryData) e a invalidação confirma em segundo plano.
 */

/** Limite do arquivo de import (o corpo de uma função na Vercel aceita até 4,5 MB). */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

const ENDPOINT = { localidades: 'localidades', interfaces: 'interfaces' };
const ROTULO = { localidades: 'localidade', interfaces: 'interface' };
const comLocalidade = (type, localidade) => (type === 'interfaces' ? { localidade } : {});

/** Chave da lista onde o item aparece (localidades da empresa, ou interfaces de uma localidade). */
const chaveDaLista = (uuid, type, localidade) =>
  type === 'interfaces' ? chaves.interfaces(uuid, localidade) : chaves.localidades(uuid);

const atualizarLista = (queryClient, chave, fn) =>
  queryClient.setQueryData(chave, (atual) => (Array.isArray(atual) ? fn(atual) : atual));

/** Tudo que depende do nome de uma localidade. */
function invalidarLocalidade(queryClient, uuid, ...nomes) {
  queryClient.invalidateQueries({ queryKey: chaves.localidades(uuid) });
  for (const nome of nomes) {
    queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, nome) });
    queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, nome) });
  }
  queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid) });
}

/** `type`: 'localidades' | 'interfaces'. mutateAsync({ nome, localidade? }). */
export function useCriarItem(type) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ nome, localidade }) =>
      api(
        ENDPOINT[type],
        'create',
        { nome, ...comLocalidade(type, localidade) },
        {
          fallback: `Erro ao adicionar ${ROTULO[type]}`,
        }
      ),
    onSuccess: (_data, { nome, localidade }) => {
      const chave = chaveDaLista(uuid, type, localidade);
      atualizarLista(queryClient, chave, (lista) => [...lista, { nome }]);
      queryClient.invalidateQueries({ queryKey: chave });
    },
  });
}

/** mutateAsync({ oldName, newName, localidade? }). */
export function useRenomearItem(type) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ oldName, newName, localidade }) =>
      api(
        ENDPOINT[type],
        'rename',
        { oldName, newName, ...comLocalidade(type, localidade) },
        {
          fallback: `Erro ao renomear ${ROTULO[type]}`,
        }
      ),
    onSuccess: (_data, { oldName, newName, localidade }) => {
      const chave = chaveDaLista(uuid, type, localidade);
      atualizarLista(queryClient, chave, (lista) =>
        lista.map((item) => (item.nome === oldName ? { ...item, nome: newName } : item))
      );
      if (type === 'localidades') invalidarLocalidade(queryClient, uuid, oldName, newName);
      else queryClient.invalidateQueries({ queryKey: chave });
    },
  });
}

/** mutateAsync({ nome, localidade? }). */
export function useExcluirItem(type) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ nome, localidade }) =>
      api(
        ENDPOINT[type],
        'delete',
        { nome, ...comLocalidade(type, localidade) },
        {
          fallback: `Erro ao excluir ${ROTULO[type]}`,
        }
      ),
    onSuccess: (_data, { nome, localidade }) => {
      const chave = chaveDaLista(uuid, type, localidade);
      atualizarLista(queryClient, chave, (lista) => lista.filter((item) => item.nome !== nome));
      if (type === 'localidades') invalidarLocalidade(queryClient, uuid, nome);
      else queryClient.invalidateQueries({ queryKey: chave });
    },
  });
}

/**
 * Importa o config do FortiGate para a localidade. O arquivo vai como texto no JSON.
 * A API APAGA as interfaces e os objetos de import da localidade e grava os do arquivo.
 * mutateAsync({ file, localidade }) → { interfaces: string[], objetos: string[] }.
 */
export function useImportarConfig() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, localidade }) => {
      if (file.size > IMPORT_MAX_BYTES) {
        const error = new Error('O arquivo passa de 4 MB. Exporte só as seções pedidas no passo a passo.');
        error.status = 413;
        throw error;
      }
      const conteudo = await file.text();
      const data = await api(
        'localidades',
        'import',
        { localidade, conteudo },
        {
          fallback: 'Erro ao importar o arquivo.',
        }
      );
      return {
        interfaces: Array.isArray(data.interfaces) ? data.interfaces : [],
        objetos: Array.isArray(data.objetos) ? data.objetos : [],
      };
    },
    onSuccess: (_data, { localidade }) => {
      queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, localidade) });
      queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, localidade) });
    },
  });
}
