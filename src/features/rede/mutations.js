import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { traduzirAgora } from '@/i18n/nucleo';
import { api } from '@/lib/api';
import { removerPsk } from '@/lib/psk';
import { chaves } from '@/lib/query-keys';

/**
 * Escritas de localidades e interfaces (POST /api/localidades e /api/interfaces) como mutations do
 * TanStack Query. A empresa vem do token no servidor; o front só manda nomes.
 * Erros lançam Error com `status` (409 = nome duplicado, 404 = não existe mais).
 *
 * Invalidação (o que cada escrita muda no servidor):
 * - localidade criada: a lista de localidades, o `me` (contagem de localidades por Filha) e os clientes (localidades de cada um);
 * - localidade atualizada (nome e Filha): otimista na lista; localidades, `me`, clientes e, se o nome mudou, o mesmo do renomear;
 * - localidade renomeada ou excluída: localidades, interfaces e objetos daquela localidade (nome antigo e
 *   novo) e as tarefas (renomear_localidade muda `tasks.localidade`);
 * - interface criada, renomeada ou excluída: as interfaces da localidade;
 * - import: interfaces e objetos da localidade.
 * Nas listas, o resultado entra no cache na hora (setQueryData) e a invalidação confirma em segundo plano.
 */

/** Limite do arquivo de import (o corpo de uma função na Vercel aceita até 4,5 MB). */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

/** Categorias do resumo da importação, na ordem da tela (as chaves de `contagem` da resposta de localidades/import). */
export const CONTAGEM_IMPORT = [
  'zonas',
  'sdwan',
  'interfaces',
  // VPN (024).
  'tuneis',
  'nomesVpn',
  'enderecos',
  'gruposEndereco',
  // NAT (023).
  'vips',
  'gruposVip',
  'ippools',
  'servicos',
  'gruposServico',
  'usuarios',
  'gruposUsuario',
  'regras',
  // T1: perfis de segurança.
  'gruposPerfis',
  'perfisSsl',
  'perfisAv',
  'perfisWeb',
  'perfisDns',
  'perfisApp',
  'perfisIps',
];

const ENDPOINT = { localidades: 'localidades', interfaces: 'interfaces' };
const comLocalidade = (type, localidade) => (type === 'interfaces' ? { localidade } : {});

/** Chave da lista onde o item aparece (localidades da empresa, ou interfaces de uma localidade). */
const chaveDaLista = (uuid, type, localidade) =>
  type === 'interfaces' ? chaves.interfaces(uuid, localidade) : chaves.localidades(uuid);

const atualizarLista = (queryClient, chave, fn) =>
  queryClient.setQueryData(chave, (atual) => (Array.isArray(atual) ? fn(atual) : atual));

/** Tudo que depende do nome de uma localidade. */
function invalidarLocalidade(queryClient, uuid, ...nomes) {
  queryClient.invalidateQueries({ queryKey: chaves.localidades(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.clientes(uuid) });
  for (const nome of nomes) {
    queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, nome) });
    queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, nome) });
    queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, nome) });
  }
  queryClient.invalidateQueries({ queryKey: chaves.tarefas(uuid) });
  queryClient.invalidateQueries({ queryKey: chaves.tarefa(uuid) });
}

/**
 * `type`: 'localidades' | 'interfaces'. mutateAsync({ nome, localidade?, filha? }).
 * `filha` (obrigatória para localidades): uuid da empresa Filha dona da localidade nova.
 */
export function useCriarItem(type) {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ nome, localidade, filha }) =>
      api(
        ENDPOINT[type],
        'create',
        { nome, ...comLocalidade(type, localidade), ...(type === 'localidades' ? { filha } : {}) },
        {
          fallback: `app.erros.adicionar.${type}`,
        }
      ),
    onSuccess: (_data, { nome, localidade, filha }) => {
      const chave = chaveDaLista(uuid, type, localidade);
      const novo = type === 'localidades' ? { nome, filha: filha ? { uuid: filha, nome: null } : null } : { nome };
      atualizarLista(queryClient, chave, (lista) => [...lista, novo]);
      queryClient.invalidateQueries({ queryKey: chave });
      if (type === 'localidades') {
        queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
        queryClient.invalidateQueries({ queryKey: chaves.clientes(uuid) });
      }
    },
  });
}

/** Erros que a tela mostra no próprio campo (nome duplicado, Filha inválida, validação): sem toast. */
export const erroDeCampo = (err) => err?.status === 409 || err?.code === 'filha_invalida' || err?.code === 'validacao';

/**
 * Pai salva nome e Filha da localidade num pedido só (`localidades.update`, uma transação no banco).
 * Otimista: a linha muda na hora; em erro, volta ao que era (toast, menos para erros de campo, que a tela mostra).
 * mutateAsync({ nome, novoNome, filha }) → { nome, filha, filhaAnterior, interfaces, objetos, tarefas }.
 */
export function useAtualizarLocalidade() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  const chave = chaves.localidades(uuid);
  return useMutation({
    mutationFn: ({ nome, novoNome, filha }) =>
      api('localidades', 'update', { nome, novoNome, filha }, { fallback: 'app.erros.atualizarLocalidade' }),
    onMutate: async ({ nome, novoNome, filha }) => {
      await queryClient.cancelQueries({ queryKey: chave });
      const anterior = queryClient.getQueryData(chave);
      atualizarLista(queryClient, chave, (lista) =>
        lista.map((item) =>
          item.nome === nome
            ? {
                ...item,
                nome: novoNome,
                filha: { uuid: filha, nome: item.filha?.uuid === filha ? item.filha.nome : null },
              }
            : item
        )
      );
      return { anterior };
    },
    onError: (err, _vars, contexto) => {
      if (contexto?.anterior !== undefined) queryClient.setQueryData(chave, contexto.anterior);
      if (!erroDeCampo(err)) toast.error(err.message || traduzirAgora('app.erros.atualizarLocalidade'));
    },
    onSuccess: (_data, { nome, novoNome }) => {
      if (novoNome !== nome) invalidarLocalidade(queryClient, uuid, nome, novoNome);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: chave });
      queryClient.invalidateQueries({ queryKey: chaves.me(uuid) });
      queryClient.invalidateQueries({ queryKey: chaves.clientes(uuid) });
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
          fallback: `app.erros.renomear.${type}`,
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
          fallback: `app.erros.excluir.${type}`,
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
 * Importa o config do FortiGate para a localidade. O arquivo vai como texto no JSON (o servidor não o guarda).
 * A API APAGA as interfaces e os objetos de import da localidade e grava os do arquivo.
 * mutateAsync({ file, localidade }) → { contagem: { interfaces, zonas, sdwan, enderecos, gruposEndereco, servicos,
 * gruposServico, usuarios, gruposUsuario, regras }, importadoEm, objetosDeTarefaMantidos } (só números, T0).
 */
export function useImportarConfig() {
  const { uuid } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, localidade }) => {
      if (file.size > IMPORT_MAX_BYTES) {
        const error = new Error(traduzirAgora('app.erros.arquivoGrande'));
        error.status = 413;
        throw error;
      }
      // A chave da VPN (psksecret) sai do texto aqui, antes do envio: nunca chega ao servidor.
      const conteudo = removerPsk(await file.text());
      const data = await api(
        'localidades',
        'import',
        { localidade, conteudo },
        {
          fallback: 'app.erros.importar',
        }
      );
      const contagem = Object.fromEntries(CONTAGEM_IMPORT.map((chave) => [chave, Number(data.contagem?.[chave]) || 0]));
      return {
        contagem,
        importadoEm: data.importadoEm ?? null,
        // T1: modo NGFW lido do arquivo e se `config system settings` veio nele.
        ngfwModo: data.ngfwModo ?? null,
        settingsPresente: data.settingsPresente !== false,
        // NAT (023): true | false | null (null = arquivo gerado com os comandos antigos).
        centralNat: data.centralNat ?? null,
        objetosDeTarefaMantidos: Number(data.objetosDeTarefaMantidos) || 0,
      };
    },
    onSuccess: (_data, { localidade }) => {
      queryClient.invalidateQueries({ queryKey: chaves.interfaces(uuid, localidade) });
      queryClient.invalidateQueries({ queryKey: chaves.objetos(uuid, localidade) });
      queryClient.invalidateQueries({ queryKey: chaves.inventario(uuid, localidade) });
    },
  });
}
