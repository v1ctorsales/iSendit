import { useCallback, useMemo, useReducer, useState } from 'react';
import { toast } from 'sonner';
import { focusField } from '@/components/forms/field-utils';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import {
  useInterfaces,
  useInventarioStatus,
  useLocalidades,
  useObjetos,
  usePrefetchLocalidade,
} from '@/features/rede/hooks';
import { useCriarRegra } from '@/features/tarefas/mutations';
import { useVerificarNome } from '@/features/tarefas/queries';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_REGRA, problemaDoComentario } from '@/lib/comentario';
import { splitAlias } from '@/lib/interfaces';
import { ehVip, sugestoesDoCampo } from '@/lib/inventario';
import { natDoPayload, situacaoDoNat, vipsComInterfaceErrada } from '@/lib/nat';
import { faltasDosPerfis, perfisDoPayload, situacaoDosPerfis } from '@/lib/perfis';
import { useCamposDoInventario } from './campos-do-inventario';
import { resultadoDoPainel } from './novo-objeto';
import { CAMPO_POOL, CAMPOS, INITIAL, missingFields, reducer } from './regra-estado';

/**
 * Formulário de regra: o estado (`regra-estado.js`), as conferências e o envio. A tela é o `RegraForm`, que recebe o que
 * este hook devolve. Usado por /firewall e por Pedir com IA (025).
 *
 * - conversaIa: id da conversa que preencheu a regra (selo "Criada com IA"), também nos objetos pedidos pelo painel.
 * - onEnviada(resposta): depois do envio com sucesso (o toast já apareceu e o formulário já foi limpo).
 * - onObjetoDoTermo(origem, enviado, cabe): o painel aberto com `abrirNovoObjeto(cfg, …, { origem })` criou o objeto.
 * - onLocalidadePerdida(): no lugar de limpar a localidade quando ela deixa de ser desta empresa (404).
 */
export function useRegraForm({ conversaIa = null, onEnviada, onObjetoDoTermo, onLocalidadePerdida } = {}) {
  const { t } = useI18n();
  const [form, dispatch] = useReducer(reducer, INITIAL);
  const { mutateAsync: criarRegra, isPending: submitting } = useCriarRegra();
  const prefetchLocalidade = usePrefetchLocalidade();
  const [showErrors, setShowErrors] = useState(false);
  const set = (field) => (value) => dispatch({ type: 'set', field, value });

  const localidades = useLocalidades();
  const semLocalidadesTexto = useSemLocalidadesTexto();
  const interfaces = useInterfaces(form.localidade);
  // Volta ao focar a janela mesmo com o cache fresco: um objeto pedido em "Enviar objeto" (outra aba) aparece aqui.
  const objetos = useObjetos(form.localidade, { refetchOnWindowFocus: 'always' });
  const semLocalidade = !form.localidade;
  const objetosLoading = Boolean(form.localidade) && objetos.loading;
  const inventario = useInventarioStatus(form.localidade, { refetchOnWindowFocus: 'always' });
  // Localidade importada antes da 016 (sem serviços): nada de regra nova até a administradora reimportar.
  const desatualizado = Boolean(form.localidade) && inventario.data?.temServicos === false;
  const nome = useVerificarNome({ localidade: form.localidade, espaco: 'regra', nome: form.nomeRegra });
  const nomeRepetido = nome.livre === false;
  // T1: a seção de perfis só vale numa localidade profile-based com perfis importados.
  const situacaoPerfis = form.localidade ? situacaoDosPerfis(inventario.data) : null;
  const perfisValem = situacaoPerfis === 'ok' && form.action === 'accept';
  const faltasPerfis = perfisValem ? faltasDosPerfis(form.perfis) : [];

  // NAT (023): VIP e IP pool só com o Central NAT desligado (e lido: null = comandos antigos).
  const situacaoNat = form.localidade ? situacaoDoNat(inventario.data) : null;
  const vipsValem = situacaoNat === 'ok';

  // Campos restritos ao inventário e o painel Novo objeto (T1 fase 3).
  const aceitar = useCallback((o) => vipsValem || !o.vip, [vipsValem]);
  const pools = useMemo(() => sugestoesDoCampo(objetos.data, CAMPO_POOL.campo), [objetos.data]);
  const onObjetoCriado = (contexto, enviado) => {
    const { cabe, outroCampo } = resultadoDoPainel(contexto, enviado);
    // `cabe` é falso num pedido no meio da conversa, que não tem campo de destino: o toast diz onde escolher o objeto.
    if (contexto.origem) onObjetoDoTermo?.(contexto.origem, enviado, cabe);
    else if (cabe) dispatch({ type: 'adicionarObjeto', chave: contexto.chave, nome: enviado.nome });
    const numero = enviado.resposta?.numero;
    toast.success(
      numero ? t('formularios.novoObjeto.enviadoNumero', { numero }) : t('formularios.novoObjeto.enviado'),
      {
        description: cabe
          ? `${t(`formularios.objeto.titulos.${enviado.formType}`)} ${enviado.nome}`
          : t(`formularios.novoObjeto.naoCabe.${outroCampo}`),
      }
    );
  };
  const { lists, rejeitados, restrito, comNovoObjeto, pedirAbaixo, painel, abrirPainel } = useCamposDoInventario({
    campos: CAMPOS,
    form,
    set,
    objetos,
    aceitar,
    tela: 'regra',
    onCriado: onObjetoCriado,
    conversaIa,
  });

  // VIPs escolhidos no destino (023): a interface de cada um tem que servir para a origem, conferida na hora (também
  // quando a origem muda depois).
  const vipsDoDestino = useMemo(
    () => objetos.data.filter((o) => ehVip(o) && lists.destino.includes(o.nome)),
    [objetos.data, lists.destino]
  );
  const vipsErrados = vipsComInterfaceErrada(vipsDoDestino, form.interfaceOrigem, interfaces.data);
  const vipErro =
    vipsDoDestino.length && situacaoNat && !vipsValem
      ? t(situacaoNat === 'central_nat' ? 'formularios.regra.nat.central' : 'formularios.regra.nat.reimportar')
      : vipsErrados.length
        ? t('formularios.regra.vipInterface', {
            interface: [...new Set(vipsErrados.map((v) => v.extintf))].join(', '),
          })
        : undefined;
  const natValem = form.action === 'accept' && situacaoNat !== 'central_nat';
  const faltaPool =
    natValem && form.natOpcao === 'pool' && !objetosLoading && !pools.some((p) => p.nome === form.natPool);
  const nat = natDoPayload(
    { opcao: form.natOpcao, pool: form.natPool },
    { action: form.action, situacao: situacaoNat }
  );

  const missing = missingFields(form, lists, {
    rejeitados,
    nomeRepetido,
    faltasPerfis,
    vipBloqueado: Boolean(vipErro),
    faltaPool,
  });
  const missingIds = new Set(missing.map(([id]) => id));
  const errorFor = (id, text) => (showErrors && missingIds.has(id) ? text : undefined);
  /** Erro de um campo restrito: o obrigatório, ou "não encontrado" para o texto que sobrou. */
  const erroDoCampo = (id, obrigatorio) =>
    errorFor(
      id,
      rejeitados[id] ? t('formularios.regra.naoEncontrados', { itens: rejeitados[id].join(', ') }) : obrigatorio
    );
  const erroDestino = vipErro ?? erroDoCampo('regra-obj-destino', t('formularios.regra.informeObjDestino'));
  const errosPerfis = Object.fromEntries(
    showErrors ? faltasPerfis.map((falta) => [falta, t(`formularios.regra.perfis.erros.${falta}`)]) : []
  );
  // Auditoria (020): o erro do comentário aparece enquanto digita, antes do envio.
  const comentarioProblema = problemaDoComentario(form.desc, MAX_COMENTARIO_REGRA);
  const comentarioErro =
    comentarioProblema === 'marcador'
      ? t('formularios.comentarioMarcadorErro')
      : comentarioProblema === 'tamanho'
        ? t('formularios.comentarioMax', { max: MAX_COMENTARIO_REGRA })
        : undefined;
  const nomeErro = nomeRepetido
    ? t(`formularios.regra.nomeRepetido.${nome.motivo === 'chamado' ? 'chamado' : 'firewall'}`)
    : errorFor('regra-nome', t('formularios.regra.informeNome'));

  const summary = [
    `${splitAlias(form.interfaceOrigem).nome || '?'} → ${splitAlias(form.interfaceDestino).nome || '?'}`,
    t('formularios.regra.resumoObjetos', { n: lists.origem.length + lists.destino.length }),
    t('formularios.regra.resumoServicos', { n: lists.portas.length }),
    t(
      form.action === 'accept'
        ? nat.nat === 'enable'
          ? form.natOpcao === 'pool'
            ? 'formularios.regra.resumoPermitirPool'
            : 'formularios.regra.resumoPermitirNat'
          : 'formularios.regra.resumoPermitir'
        : 'formularios.regra.resumoNegar',
      { pool: form.natPool || '?' }
    ),
    perfisValem && form.perfis.ativo
      ? form.perfis.tipo === 'grupo'
        ? t('formularios.regra.perfis.resumoGrupo', { grupo: form.perfis.grupo || '?' })
        : t('formularios.regra.perfis.resumoIndividuais', {
            n: ['av', 'web', 'dns', 'app', 'ips'].filter((c) => form.perfis[c]).length,
            inspecao: form.perfis.inspecao,
          })
      : null,
    // Só o que foge do padrão: log de todas as sessões e regra pedida desabilitada.
    form.logTodo ? t('formularios.regra.resumoLogTodo') : null,
    form.habilitada ? null : t('formularios.regra.resumoDesabilitada'),
  ]
    .filter(Boolean)
    .join(' · ');

  const reset = () => {
    dispatch({ type: 'reset' });
    setShowErrors(false);
  };
  const aoPerderLocalidade = onLocalidadePerdida ?? (() => dispatch({ type: 'localidade', value: '' }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || desatualizado) return;
    if (missing.length) {
      setShowErrors(true);
      focusField(missing[0][0]);
      return;
    }

    // Mesmas chaves e formatos do FormRegraFW antigo. A empresa e a Pai vêm do token no servidor.
    const payload = {
      nomeRegra: form.nomeRegra,
      porta: lists.portas.join(','),
      interfaceOrigem: form.interfaceOrigem,
      interfaceDestino: form.interfaceDestino,
      objetoorigem: lists.origem.join(','),
      objetodestino: lists.destino.join(','),
      objetouser: lists.users.join(','),
      objetogrupo: lists.grupos.join(','),
      desc: form.desc,
      obs: form.obs,
      action: form.action,
      localidade: form.localidade,
      // 023: `{ nat, natPool }` (Central NAT e Negar = disable, sem pool).
      ...nat,
      logTodo: form.logTodo,
      habilitada: form.habilitada,
      // T1: null sem perfis (seção desligada, Negar ou localidade que não aceita perfis).
      perfis: perfisValem ? perfisDoPayload(form.perfis, form.action) : null,
      // O selo só vale se a conversa preencheu algo.
      ...(conversaIa && form.ia.recentes.seq > 0 ? { conversaIa } : {}),
    };

    try {
      const r = await criarRegra(payload);
      // T1 fase 3: usa objeto de chamado ainda não concluído = a regra nasce bloqueada (dependência, fase 2).
      const deps = (r?.dependencias ?? []).filter((d) => d.numero);
      const titulo = deps.length
        ? t(deps.length === 1 ? 'formularios.regra.enviadaBloqueada' : 'formularios.regra.enviadaBloqueadaVarias', {
            numero: r.numero ?? '?',
            chamados: deps.map((d) => `#${d.numero}`).join(', '),
          })
        : r?.numero
          ? t('formularios.regra.enviadaNumero', { numero: r.numero })
          : t('formularios.regra.enviada');
      toast.success(titulo, { description: form.nomeRegra, duration: deps.length ? 8000 : undefined });
      reset();
      onEnviada?.(r);
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarRegra'));
      // T0 fase 2: o servidor confere de novo o inventário e o nome; os campos mostram o motivo.
      if (['nome_duplicado', 'objeto_inexistente', 'vip_interface'].includes(err.code)) setShowErrors(true);
      // Perfis (T1): os erros vêm do servidor e já estão no toast.
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      if (err.status === 404) aoPerderLocalidade();
    }
  };

  /** T2: interface escolhida que é o túnel de um chamado aberto: a regra nasce bloqueada (o selo já aparece nela). */
  const ajudaDaInterface = (nome) =>
    interfaces.data.find((i) => i.nome === nome)?.pendente ? t('formularios.pendente.dica') : undefined;

  return {
    form,
    dispatch,
    set,
    reset,
    lists,
    missing,
    missingIds,
    showErrors,
    setShowErrors,
    summary,
    submitting,
    handleSubmit,
    localidades,
    semLocalidadesTexto,
    prefetchLocalidade,
    semLocalidade,
    desatualizado,
    interfaces,
    objetos,
    objetosLoading,
    nome,
    nomeErro,
    comentarioErro,
    errorFor,
    erroDoCampo,
    erroDestino,
    vipsDoDestino,
    vipsErrados,
    ajudaDaInterface,
    situacaoPerfis,
    errosPerfis,
    situacaoNat,
    pools,
    restrito,
    comNovoObjeto,
    pedirAbaixo,
    painel,
    abrirNovoObjeto: abrirPainel,
  };
}
