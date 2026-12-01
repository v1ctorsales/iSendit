import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';

/** Interfaces que o FortiGate sempre aceita e que o formulário antigo oferecia antes das importadas. */
export const INTERFACES_EXTRAS = [{ nome: 'any' }, { nome: 'virtual-wan-link' }];

/**
 * Empresa dona dos dados de rede (localidades, interfaces, objetos): a própria Pai,
 * ou a Pai da Filha logada.
 */
export function useEmpresaDona() {
  const { destinataria, uuid, empresaPai } = useAuth();
  return destinataria ? uuid : empresaPai;
}

/**
 * GET JSON com loading, erro e cancelamento: trocar a URL (ex.: outra localidade) aborta
 * a requisição anterior, então uma resposta atrasada nunca sobrescreve a atual.
 * url = null não busca nada e devolve a lista vazia.
 */
function useJsonList(url, errorMessage) {
  // `for` guarda a chave da busca a que o estado se refere: no render em que a URL muda
  // (ou num "Tentar de novo"), os dados antigos já não aparecem (loading até a nova resposta).
  const [state, setState] = useState({ for: null, data: [], error: null });
  const [attempt, setAttempt] = useState(0);

  // Cada busca tem uma chave (URL + tentativa): "Tentar de novo" volta ao loading sem setState no efeito.
  const key = url ? `${url}#${attempt}` : null;

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();

    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.message || errorMessage);
        setState({ for: key, data: Array.isArray(body) ? body : [], error: null });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ for: key, data: [], error: err.message || errorMessage });
      });

    return () => controller.abort();
  }, [key, url, errorMessage]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  // Atualiza a lista local depois de uma escrita bem-sucedida, sem refazer o GET.
  // `updater` recebe a lista atual e devolve uma NOVA lista (sem mutação).
  const mutate = useCallback(
    (updater) => setState((s) => (s.for === key && !s.error ? { ...s, data: updater(s.data) } : s)),
    [key]
  );
  const current = Boolean(key) && state.for === key;
  return {
    data: current ? state.data : EMPTY,
    loading: Boolean(url) && !current,
    error: current ? state.error : null,
    reload,
    mutate,
  };
}

const EMPTY = [];

const qs = (params) => new URLSearchParams(params).toString();

/** Localidades da empresa dona: [{ nome }]. */
export function useLocalidades() {
  const empresa = useEmpresaDona();
  const url = empresa ? `/api/getInterfaceOuLocalidade?${qs({ type: 'localidades', empresa })}` : null;
  return useJsonList(url, 'Erro ao buscar localidades');
}

/** Interfaces cadastradas na localidade, sem as extras (tela de Configurações): [{ nome, created_at? }]. */
export function useInterfacesCadastradas(localidade) {
  const empresa = useEmpresaDona();
  const url =
    empresa && localidade ? `/api/getInterfaceOuLocalidade?${qs({ type: 'interfaces', localidade, empresa })}` : null;
  return useJsonList(url, 'Erro ao buscar interfaces');
}

/** Interfaces da localidade, com `any` e `virtual-wan-link` no início (formulários): [{ nome, created_at? }]. */
export function useInterfaces(localidade) {
  const result = useInterfacesCadastradas(localidade);
  const ready = Boolean(localidade) && !result.loading && !result.error;
  const data = useMemo(() => (ready ? [...INTERFACES_EXTRAS, ...result.data] : []), [ready, result.data]);
  return { ...result, data };
}

/** Objetos (address/addrgrp) da localidade: [{ nome, info }]. */
export function useObjetos(localidade) {
  const empresa = useEmpresaDona();
  const url = empresa && localidade ? `/api/handleObjects?${qs({ empresa, localidade })}` : null;
  return useJsonList(url, 'Erro ao buscar objetos');
}
