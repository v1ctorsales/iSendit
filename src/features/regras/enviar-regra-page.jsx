import { useMemo, useReducer, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Check,
  FileText,
  Loader2,
  MapPin,
  Network,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ChipsInput } from '@/components/forms/chips-input';
import { mergeTokens, resolvedorDeNomes } from '@/components/forms/chips';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { InterfaceSelect } from '@/components/forms/interface-select';
import { splitAlias } from '@/lib/interfaces';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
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
import { ehVip, infoLegivel, sugestoesDoCampo } from '@/lib/inventario';
import { natDoPayload, situacaoDoNat, vipsComInterfaceErrada } from '@/lib/nat';
import { cn } from '@/lib/utils';
import { faltasDosPerfis, idDoPerfil, PERFIS_INICIAL, perfisDoPayload, situacaoDosPerfis } from '@/lib/perfis';
import { ID_NAT_POOL, NatSecao } from './nat-secao';
import { NovoObjetoPainel } from './novo-objeto-painel';
import { contextoDoCampo, resultadoDoPainel, selecionarNoCampo } from './novo-objeto';
import { PerfisSecao } from './perfis-secao';

const FORM_ID = 'form-regra';
const MAX_NOME_POLICY = 35;

/**
 * Campos de seleção restritos ao inventário da localidade (T0 fase 2): [chave no estado, id do campo, categoria
 * (src/lib/inventario.js), tipo sugerido no painel Novo objeto (T1 fase 3; null = não dá para pedir pelo iSendIt)].
 */
const CAMPOS = [
  { chave: 'origem', id: 'regra-obj-origem', campo: 'enderecoOrigem', pedir: 'ip' },
  { chave: 'destino', id: 'regra-obj-destino', campo: 'enderecoDestino', pedir: 'ip' },
  { chave: 'portas', id: 'regra-portas', campo: 'servico', pedir: 'servico' },
  { chave: 'users', id: 'regra-users', campo: 'usuario', pedir: null },
  { chave: 'grupos', id: 'regra-grupos', campo: 'grupoUsuario', pedir: null },
];

/** IP pool do NAT (023): um só, num Combobox (não é uma lista de chips, então fica fora de CAMPOS). */
const CAMPO_POOL = { chave: 'natPool', id: ID_NAT_POOL, campo: 'ippool', pedir: 'ippool' };

const INITIAL = {
  localidade: '',
  interfaceOrigem: '',
  interfaceDestino: '',
  origem: [],
  origemText: '',
  destino: [],
  destinoText: '',
  users: [],
  usersText: '',
  grupos: [],
  gruposText: '',
  portas: [],
  portasText: '',
  action: 'accept',
  // NAT (023): 'sem' | 'interface' | 'pool' (src/lib/nat.js).
  natOpcao: 'sem',
  natPool: '',
  // Log e status da regra: desligado = só eventos de segurança (`set logtraffic utm`); habilitada = `set status enable`.
  logTodo: false,
  habilitada: true,
  nomeRegra: '',
  desc: '',
  obs: '',
  // T1: seção "Perfis de segurança" (src/lib/perfis.js).
  perfis: PERFIS_INICIAL,
};

function reducer(state, event) {
  switch (event.type) {
    case 'set':
      // Com Negar, os perfis (T1) e o NAT (023) escolhidos são descartados (só valem para Permitir).
      if (event.field === 'action' && event.value !== 'accept') {
        return { ...state, action: event.value, perfis: PERFIS_INICIAL, natOpcao: 'sem', natPool: '' };
      }
      return { ...state, [event.field]: event.value };
    case 'localidade': {
      // Trocar a localidade limpa interfaces, objetos, serviços, usuários e grupos, que são dela (corrige B16; T0).
      if (event.value === state.localidade) return state;
      const limpos = Object.fromEntries(
        CAMPOS.flatMap(({ chave }) => [
          [chave, []],
          [`${chave}Text`, ''],
        ])
      );
      // Os perfis (T1) e o NAT (023) também são da localidade.
      return {
        ...state,
        localidade: event.value,
        interfaceOrigem: '',
        interfaceDestino: '',
        perfis: PERFIS_INICIAL,
        natOpcao: 'sem',
        natPool: '',
        ...limpos,
      };
    }
    case 'adicionarObjeto':
      // T1 fase 3: o objeto pedido pelo painel Novo objeto entra selecionado no campo que abriu o painel.
      return selecionarNoCampo(state, event.chave, event.nome);
    case 'reset':
      // Depois do envio: limpa tudo e mantém a localidade (como o formulário antigo).
      return { ...INITIAL, localidade: state.localidade };
    default:
      return state;
  }
}

/**
 * O que impede o envio, na ordem da tela: [id do campo, chave do texto do "Falta:"]. Além dos obrigatórios: texto
 * digitado que não existe no inventário (T0) e nome de regra repetido.
 */
function missingFields(form, lists, { rejeitados, nomeRepetido, faltasPerfis, vipBloqueado, faltaPool }) {
  const out = [];
  const f = (chave) => `formularios.regra.faltam.${chave}`;
  const corrigir = (id) => rejeitados[id] && out.push([id, f('corrigir')]);
  if (!form.localidade) out.push(['regra-localidade', f('localidade')]);
  if (!form.interfaceOrigem) out.push(['regra-if-origem', f('ifOrigem')]);
  if (!lists.origem.length) out.push(['regra-obj-origem', f('objOrigem')]);
  else corrigir('regra-obj-origem');
  corrigir('regra-users');
  corrigir('regra-grupos');
  if (!form.interfaceDestino) out.push(['regra-if-destino', f('ifDestino')]);
  if (!lists.destino.length) out.push(['regra-obj-destino', f('objDestino')]);
  else if (rejeitados['regra-obj-destino']) corrigir('regra-obj-destino');
  else if (vipBloqueado) out.push(['regra-obj-destino', f('vip')]);
  if (!lists.portas.length) out.push(['regra-portas', f('porta')]);
  else corrigir('regra-portas');
  // T1: perfis (só com a seção ligada, Permitir e a localidade profile-based).
  const ID_DA_FALTA = { ssl: idDoPerfil('ssl'), alemDoSsl: idDoPerfil('av'), grupo: idDoPerfil('grupo') };
  for (const falta of faltasPerfis) out.push([ID_DA_FALTA[falta], f(`perfis.${falta}`)]);
  if (faltaPool) out.push([ID_NAT_POOL, f('natPool')]);
  if (!form.nomeRegra.trim()) out.push(['regra-nome', f('nome')]);
  else if (nomeRepetido) out.push(['regra-nome', f('nomeRepetido')]);
  // Auditoria (020): sem ISendIt# e dentro do limite (contado escapado, como no servidor).
  if (problemaDoComentario(form.desc, MAX_COMENTARIO_REGRA)) out.push(['regra-desc', f('comentario')]);
  return out;
}

export function EnviarRegraPage() {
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

  // Sugestões e resolvedor de cada campo restrito (o que entra é o nome exato do inventário).
  const sugestoes = useMemo(
    () =>
      Object.fromEntries(
        CAMPOS.map(({ chave, campo }) => [
          chave,
          sugestoesDoCampo(objetos.data, campo).filter((o) => vipsValem || !o.vip),
        ])
      ),
    [objetos.data, vipsValem]
  );
  const pools = useMemo(() => sugestoesDoCampo(objetos.data, CAMPO_POOL.campo), [objetos.data]);
  const resolvers = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(sugestoes).map(([chave, lista]) => [chave, resolvedorDeNomes(lista.map((o) => o.nome))])
      ),
    [sugestoes]
  );

  // Chips + texto ainda pendente no campo, dividido por vírgula (corrige B15); só o que existe no inventário.
  const merged = useMemo(
    () =>
      Object.fromEntries(
        CAMPOS.map(({ chave }) => [
          chave,
          mergeTokens(form[chave], form[`${chave}Text`], { resolve: resolvers[chave] }),
        ])
      ),
    [form, resolvers]
  );
  const lists = useMemo(
    () => Object.fromEntries(Object.entries(merged).map(([chave, m]) => [chave, m.value])),
    [merged]
  );
  // Texto que não existe no inventário (só depois de carregar os objetos), por id do campo.
  const rejeitados = Object.fromEntries(
    CAMPOS.filter(({ chave }) => !objetos.loading && merged[chave].rejected.length).map(({ chave, id }) => [
      id,
      merged[chave].rejected,
    ])
  );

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

  /**
   * Painel Novo objeto (T1 fase 3): `contexto` do campo que abriu (tipo sugerido, nome da pesquisa, quem abriu) e uma
   * `chave` nova a cada abertura (o formulário do painel recomeça; o da regra não muda).
   */
  const [painel, setPainel] = useState(null);
  const abrirPainel = (cfgCampo, texto, opener) =>
    setPainel((p) => ({
      aberto: true,
      chave: (p?.chave ?? 0) + 1,
      contexto: { ...contextoDoCampo(cfgCampo, texto), opener },
    }));
  const fecharPainel = () => setPainel((p) => (p ? { ...p, aberto: false } : p));
  const onObjetoCriado = (enviado) => {
    const { contexto } = painel;
    const { cabe, outroCampo } = resultadoDoPainel(contexto, enviado);
    if (cabe) dispatch({ type: 'adicionarObjeto', chave: contexto.chave, nome: enviado.nome });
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

  /** Botão que abre o painel (a mensagem "Objeto não encontrado" e o aviso abaixo do campo). */
  const botaoAbrirPainel = (cfgCampo, texto) => (
    <button
      type="button"
      onClick={(e) => abrirPainel(cfgCampo, texto, e.currentTarget)}
      className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Plus className="size-3.5" aria-hidden="true" />
      {t('formularios.regra.abrirNovoObjeto')}
    </button>
  );
  /** Conteúdo da lista quando a pesquisa não acha nada. */
  function conteudoNaoEncontrado(cfgCampo, texto) {
    if (!cfgCampo.pedir) return t('formularios.regra.naoEncontradoInventario');
    return (
      <div className="grid gap-2">
        <p>{t('formularios.regra.objetoNaoEncontrado')}</p>
        {botaoAbrirPainel(cfgCampo, texto)}
      </div>
    );
  }
  const naoEncontrado = (cfgCampo) => (texto) => conteudoNaoEncontrado(cfgCampo, texto);
  /** Abaixo do campo (alcançável pelo teclado): o pedido do objeto quando sobrou texto que não existe. */
  const pedirAbaixo = (cfgCampo) =>
    cfgCampo.pedir && rejeitados[cfgCampo.id] ? (
      <p className="text-xs text-muted-foreground">
        {t('formularios.regra.solicitarCriacao')} {botaoAbrirPainel(cfgCampo, form[`${cfgCampo.chave}Text`])}
      </p>
    ) : null;
  /** ChipsInput com o botão Novo objeto ao lado (endereços de origem e destino, serviço). */
  const comNovoObjeto = (cfgCampo, chips) => (
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">{chips}</div>
      <Button
        type="button"
        variant="outline"
        className="h-10 shrink-0 gap-1.5 px-3"
        disabled={semLocalidade}
        onClick={(e) => abrirPainel(cfgCampo, form[`${cfgCampo.chave}Text`], e.currentTarget)}
        aria-label={t('formularios.regra.novoObjetoAria', {
          campo: t(`formularios.regra.campoNovoObjeto.${cfgCampo.chave}`),
        })}
      >
        <Plus aria-hidden="true" />
        <span className="hidden sm:inline">{t('formularios.regra.novoObjeto')}</span>
      </Button>
    </div>
  );
  /** Props comuns dos ChipsInput restritos. */
  const restrito = (cfg) => ({
    id: cfg.id,
    value: form[cfg.chave],
    onChange: set(cfg.chave),
    inputValue: form[`${cfg.chave}Text`],
    onInputValueChange: set(`${cfg.chave}Text`),
    suggestions: sugestoes[cfg.chave],
    allowFreeText: false,
    loading: objetosLoading,
    disabled: semLocalidade,
    emptyText: t('formularios.regra.inventarioVazio'),
    notFound: naoEncontrado(cfg),
  });
  const cfg = Object.fromEntries(CAMPOS.map((c) => [c.chave, c]));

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
      dispatch({ type: 'reset' });
      setShowErrors(false);
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarRegra'));
      // T0 fase 2: o servidor confere de novo o inventário e o nome; os campos mostram o motivo.
      if (['nome_duplicado', 'objeto_inexistente', 'vip_interface'].includes(err.code)) setShowErrors(true);
      // Perfis (T1): os erros vêm do servidor e já estão no toast.
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      if (err.status === 404) dispatch({ type: 'localidade', value: '' });
    }
  };

  const ifPlaceholder = t(
    semLocalidade ? 'formularios.regra.escolhaLocalidadePrimeiro' : 'formularios.seletores.interface'
  );

  return (
    <>
      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
        <PageContainer size="lg">
          <PageHeader title={t('formularios.regra.titulo')} description={t('formularios.regra.descricao')} />

          <div className="grid gap-4">
            {/* 1. Localidade */}
            <FormSection
              icon={MapPin}
              title={t('formularios.localidade')}
              description={t('formularios.regra.localidadeDescricao')}
            >
              {localidades.error ? (
                <InlineError message={localidades.error} onRetry={localidades.reload} />
              ) : (
                <FormField
                  id="regra-localidade"
                  label={t('formularios.localidade')}
                  required
                  error={errorFor('regra-localidade', t('formularios.escolhaLocalidade'))}
                  help={!localidades.loading && !localidades.data.length ? semLocalidadesTexto : undefined}
                  className="sm:max-w-md"
                >
                  <LocalidadeSelect
                    id="regra-localidade"
                    localidades={localidades.data}
                    loading={localidades.loading}
                    value={form.localidade}
                    onChange={(value) => dispatch({ type: 'localidade', value })}
                    onHighlight={prefetchLocalidade}
                    invalid={Boolean(errorFor('regra-localidade', true))}
                    aria-describedby={fieldIds('regra-localidade', { error: errorFor('regra-localidade', true) })}
                  />
                </FormField>
              )}
              {desatualizado && <AvisoAmbar>{t('formularios.regra.inventarioDesatualizado')}</AvisoAmbar>}
              {form.localidade && interfaces.error && (
                <InlineError message={interfaces.error} onRetry={interfaces.reload} />
              )}
              {form.localidade && objetos.error && (
                <InlineError
                  message={t('formularios.regra.erroObjetos', { erro: objetos.error })}
                  onRetry={objetos.reload}
                />
              )}
            </FormSection>

            {/* 2 e 3. Origem e Destino: lado a lado a partir de lg */}
            <div className="grid gap-4 lg:grid-cols-2">
              <FormSection
                icon={ArrowUpFromLine}
                title={t('formularios.regra.origem')}
                description={t('formularios.regra.origemDescricao')}
              >
                <FormField
                  id="regra-if-origem"
                  label={t('formularios.regra.interface')}
                  required
                  error={errorFor('regra-if-origem', t('formularios.regra.escolhaIfOrigem'))}
                >
                  <InterfaceSelect
                    id="regra-if-origem"
                    interfaces={interfaces.data}
                    loading={Boolean(form.localidade) && interfaces.loading}
                    disabled={semLocalidade}
                    placeholder={ifPlaceholder}
                    emptyText={t('formularios.regra.naoEncontradoInventario')}
                    value={form.interfaceOrigem}
                    onChange={set('interfaceOrigem')}
                    invalid={missingIds.has('regra-if-origem') && showErrors}
                    aria-describedby={fieldIds('regra-if-origem', { error: errorFor('regra-if-origem', true) })}
                  />
                </FormField>
                <FormField
                  id="regra-obj-origem"
                  label={t('formularios.regra.objetos')}
                  required
                  labelFor={false}
                  help={t('formularios.regra.objetosAjuda')}
                  error={erroDoCampo('regra-obj-origem', t('formularios.regra.informeObjOrigem'))}
                >
                  {comNovoObjeto(
                    cfg.origem,
                    <ChipsInput
                      {...restrito(cfg.origem)}
                      label={t('formularios.regra.objetosOrigem')}
                      placeholder={t('formularios.regra.objetosOrigemPlaceholder')}
                      invalid={missingIds.has('regra-obj-origem') && showErrors}
                      aria-describedby={fieldIds('regra-obj-origem', {
                        help: true,
                        error: errorFor('regra-obj-origem', true),
                      })}
                    />
                  )}
                  {pedirAbaixo(cfg.origem)}
                </FormField>
                <FormField
                  id="regra-users"
                  label={t('formularios.regra.usuarios')}
                  labelFor={false}
                  help={t('formularios.regra.usuariosAjuda')}
                  error={erroDoCampo('regra-users')}
                >
                  <ChipsInput
                    {...restrito(cfg.users)}
                    label={t('formularios.regra.usuarios')}
                    placeholder={t('formularios.regra.usuariosPlaceholder')}
                    invalid={missingIds.has('regra-users') && showErrors}
                    aria-describedby={fieldIds('regra-users', { help: true, error: errorFor('regra-users', true) })}
                  />
                </FormField>
                <FormField
                  id="regra-grupos"
                  label={t('formularios.regra.grupos')}
                  labelFor={false}
                  help={t('formularios.regra.gruposAjuda')}
                  error={erroDoCampo('regra-grupos')}
                >
                  <ChipsInput
                    {...restrito(cfg.grupos)}
                    label={t('formularios.regra.grupos')}
                    placeholder={t('formularios.regra.gruposPlaceholder')}
                    invalid={missingIds.has('regra-grupos') && showErrors}
                    aria-describedby={fieldIds('regra-grupos', { help: true, error: errorFor('regra-grupos', true) })}
                  />
                </FormField>
              </FormSection>

              <FormSection
                icon={ArrowDownToLine}
                title={t('formularios.regra.destino')}
                description={t('formularios.regra.destinoDescricao')}
              >
                <FormField
                  id="regra-if-destino"
                  label={t('formularios.regra.interface')}
                  required
                  error={errorFor('regra-if-destino', t('formularios.regra.escolhaIfDestino'))}
                >
                  <InterfaceSelect
                    id="regra-if-destino"
                    interfaces={interfaces.data}
                    loading={Boolean(form.localidade) && interfaces.loading}
                    disabled={semLocalidade}
                    placeholder={ifPlaceholder}
                    emptyText={t('formularios.regra.naoEncontradoInventario')}
                    value={form.interfaceDestino}
                    onChange={set('interfaceDestino')}
                    invalid={missingIds.has('regra-if-destino') && showErrors}
                    aria-describedby={fieldIds('regra-if-destino', { error: errorFor('regra-if-destino', true) })}
                  />
                </FormField>
                <FormField
                  id="regra-obj-destino"
                  label={t('formularios.regra.objetos')}
                  required
                  labelFor={false}
                  help={t('formularios.regra.semMac')}
                  error={erroDestino}
                >
                  {comNovoObjeto(
                    cfg.destino,
                    <ChipsInput
                      {...restrito(cfg.destino)}
                      label={t('formularios.regra.objetosDestino')}
                      placeholder={t('formularios.regra.objetosDestinoPlaceholder')}
                      invalid={Boolean(erroDestino)}
                      aria-describedby={fieldIds('regra-obj-destino', { help: true, error: erroDestino })}
                    />
                  )}
                  {/* 023: para onde cada VIP escolhido traduz (o que não serve para a origem, em vermelho). */}
                  {vipsDoDestino.length > 0 && (
                    <ul className="grid gap-1 text-xs text-muted-foreground">
                      {vipsDoDestino.map((v) => (
                        <li
                          key={v.nome}
                          className={cn(
                            '[overflow-wrap:anywhere]',
                            vipsErrados.some((e) => e.nome === v.nome) && 'text-destructive'
                          )}
                        >
                          <span className="font-medium">{v.nome}</span>:{' '}
                          <span className="font-mono">{infoLegivel(v) ?? '?'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {pedirAbaixo(cfg.destino)}
                </FormField>
              </FormSection>
            </div>

            {/* 4. Serviço */}
            <FormSection
              icon={Network}
              title={t('formularios.regra.servico')}
              description={t('formularios.regra.servicoDescricao')}
            >
              <FormField
                id="regra-portas"
                label={t('formularios.regra.portas')}
                required
                labelFor={false}
                help={t('formularios.regra.portasAjuda')}
                error={erroDoCampo('regra-portas', t('formularios.regra.informePortas'))}
              >
                {comNovoObjeto(
                  cfg.portas,
                  <ChipsInput
                    {...restrito(cfg.portas)}
                    label={t('formularios.regra.portasRotulo')}
                    placeholder={t('formularios.regra.portasPlaceholder')}
                    invalid={missingIds.has('regra-portas') && showErrors}
                    aria-describedby={fieldIds('regra-portas', { help: true, error: errorFor('regra-portas', true) })}
                  />
                )}
                {pedirAbaixo(cfg.portas)}
              </FormField>
            </FormSection>

            {/* 4b. Perfis de segurança (T1): opcional, desligada por padrão. */}
            <PerfisSecao
              perfis={form.perfis}
              onChange={set('perfis')}
              objetos={objetos.data}
              objetosLoading={objetosLoading}
              situacao={situacaoPerfis}
              action={form.action}
              semLocalidade={semLocalidade}
              erros={errosPerfis}
            />

            {/* 5. Ação */}
            <FormSection icon={ShieldCheck} title={t('formularios.regra.acao')}>
              {/* Ação sozinha no topo; embaixo, os dois interruptores num grid (2 colunas no desktop, 1 no celular). */}
              <div className="grid gap-2">
                <Label id="regra-acao-label">{t('formularios.regra.acao')}</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-labelledby="regra-acao-label"
                  value={form.action}
                  // Ignora o clique que "desmarcaria" o item ativo: sempre há uma ação.
                  onValueChange={(value) => value && set('action')(value)}
                  className="w-full sm:w-auto sm:justify-self-start"
                >
                  <ToggleGroupItem
                    value="accept"
                    className="h-10 flex-1 gap-2 px-4 data-[state=on]:border-emerald-600/40 data-[state=on]:bg-emerald-600/10 data-[state=on]:text-emerald-700 dark:data-[state=on]:text-emerald-400"
                  >
                    <Check aria-hidden="true" /> {t('formularios.regra.permitir')}
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="deny"
                    className="h-10 flex-1 gap-2 px-4 data-[state=on]:border-destructive/40 data-[state=on]:bg-destructive/10 data-[state=on]:text-destructive"
                  >
                    <Ban aria-hidden="true" /> {t('formularios.regra.negar')}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Log e status: sempre explícitos no script (set logtraffic e set status). */}
                <div className="flex items-start gap-3">
                  <Switch
                    id="regra-log"
                    checked={form.logTodo}
                    onCheckedChange={set('logTodo')}
                    aria-describedby="regra-log-ajuda"
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="regra-log">{t('formularios.regra.logTodo')}</Label>
                    <p id="regra-log-ajuda" className="text-xs text-muted-foreground">
                      {t('formularios.regra.logTodoAjuda')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Switch
                    id="regra-habilitada"
                    checked={form.habilitada}
                    onCheckedChange={set('habilitada')}
                    aria-describedby="regra-habilitada-ajuda"
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="regra-habilitada">{t('formularios.regra.habilitada')}</Label>
                    <p id="regra-habilitada-ajuda" className="text-xs text-muted-foreground">
                      {t('formularios.regra.habilitadaAjuda')}
                    </p>
                  </div>
                </div>
              </div>
            </FormSection>

            {/* 5b. NAT (023): só com Permitir. */}
            {form.action === 'accept' && (
              <NatSecao
                opcao={form.natOpcao}
                onOpcao={set('natOpcao')}
                pool={form.natPool}
                onPool={set('natPool')}
                pools={pools}
                loading={objetosLoading}
                situacao={situacaoNat}
                erroPool={errorFor(ID_NAT_POOL, t('formularios.regra.nat.informePool'))}
                comNovoObjeto={(controle) => comNovoObjeto(CAMPO_POOL, controle)}
              />
            )}

            {/* 6. Identificação */}
            <FormSection icon={FileText} title={t('formularios.identificacao')} columns={2}>
              <FormField
                id="regra-nome"
                label={t('formularios.regra.nome')}
                required
                // Nome único (T0 fase 2): verificado enquanto digita (300 ms depois da última tecla).
                help={
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1">
                      {nome.verificando && (
                        <>
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                          {t('formularios.regra.verificandoNome')}
                        </>
                      )}
                    </span>
                    <span aria-hidden="true" className="tabular-nums">
                      {form.nomeRegra.length}/{MAX_NOME_POLICY}
                    </span>
                  </span>
                }
                error={nomeErro}
              >
                <Input
                  id="regra-nome"
                  value={form.nomeRegra}
                  maxLength={MAX_NOME_POLICY}
                  onChange={(e) => set('nomeRegra')(e.target.value)}
                  placeholder={t('formularios.regra.nomePlaceholder')}
                  autoComplete="off"
                  className="h-10"
                  aria-invalid={Boolean(nomeErro) || undefined}
                  aria-describedby={fieldIds('regra-nome', { help: true, error: nomeErro })}
                />
              </FormField>
              <FormField
                id="regra-desc"
                label={t('formularios.descricao')}
                help={<AjudaDoComentario texto={form.desc} max={MAX_COMENTARIO_REGRA} />}
                error={comentarioErro}
              >
                <Input
                  id="regra-desc"
                  value={form.desc}
                  maxLength={MAX_COMENTARIO_REGRA}
                  onChange={(e) => set('desc')(e.target.value)}
                  placeholder={t('formularios.comentarioPlaceholder')}
                  autoComplete="off"
                  className="h-10"
                  aria-invalid={Boolean(comentarioErro) || undefined}
                  aria-describedby={fieldIds('regra-desc', { help: true, error: comentarioErro })}
                />
              </FormField>
              <FormField
                id="regra-obs"
                label={t('formularios.observacao')}
                help={t('formularios.regra.obsAjuda')}
                className="sm:col-span-2"
              >
                <Textarea
                  id="regra-obs"
                  value={form.obs}
                  onChange={(e) => set('obs')(e.target.value)}
                  placeholder={t('formularios.regra.obsPlaceholder')}
                  rows={3}
                  aria-describedby={fieldIds('regra-obs', { help: true })}
                />
              </FormField>
            </FormSection>
          </div>
        </PageContainer>

        <SubmitBar
          summary={desatualizado ? t('formularios.regra.inventarioDesatualizadoCurto') : summary}
          missing={desatualizado ? [] : missing.map(([, chave]) => t(chave))}
          submitting={submitting}
          disabled={desatualizado}
        />
      </form>
      {/* T1 fase 3: Novo objeto sem sair da regra. Fora do <form> da regra: o submit do painel subiria pelo portal até o onSubmit da regra. */}
      {painel && (
        <NovoObjetoPainel
          key={painel.chave}
          aberto={painel.aberto}
          contexto={painel.contexto}
          localidade={form.localidade}
          onCriado={onObjetoCriado}
          onFechar={fecharPainel}
        />
      )}
    </>
  );
}
