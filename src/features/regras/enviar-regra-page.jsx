import { useMemo, useReducer, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Check,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Network,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ChipsInput } from '@/components/forms/chips-input';
import { mergeTokens, resolvedorDeNomes, splitTokens } from '@/components/forms/chips';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { InterfaceSelect } from '@/components/forms/interface-select';
import { splitAlias } from '@/lib/interfaces';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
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
import { sugestoesDoCampo } from '@/lib/inventario';

const FORM_ID = 'form-regra';
const MAX_NOME_POLICY = 35;

/**
 * Campos de seleção restritos ao inventário da localidade (T0 fase 2): [chave no estado, id do campo, categoria
 * (src/lib/inventario.js), tipo sugerido em Enviar objeto quando não acha (null = não dá para pedir pelo iSendIt)].
 */
const CAMPOS = [
  { chave: 'origem', id: 'regra-obj-origem', campo: 'enderecoOrigem', pedir: 'ip' },
  { chave: 'destino', id: 'regra-obj-destino', campo: 'enderecoDestino', pedir: 'ip' },
  { chave: 'portas', id: 'regra-portas', campo: 'servico', pedir: 'servico' },
  { chave: 'users', id: 'regra-users', campo: 'usuario', pedir: null },
  { chave: 'grupos', id: 'regra-grupos', campo: 'grupoUsuario', pedir: null },
];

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
  nat: 'disable',
  nomeRegra: '',
  desc: '',
  obs: '',
};

function reducer(state, event) {
  switch (event.type) {
    case 'set':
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
      return { ...state, localidade: event.value, interfaceOrigem: '', interfaceDestino: '', ...limpos };
    }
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
function missingFields(form, lists, { rejeitados, nomeRepetido }) {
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
  else corrigir('regra-obj-destino');
  if (!lists.portas.length) out.push(['regra-portas', f('porta')]);
  else corrigir('regra-portas');
  if (!form.nomeRegra.trim()) out.push(['regra-nome', f('nome')]);
  else if (nomeRepetido) out.push(['regra-nome', f('nomeRepetido')]);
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
  // Volta ao focar a janela mesmo com o cache fresco: o objeto pedido em "Enviar objeto" (outra aba) aparece aqui.
  const objetos = useObjetos(form.localidade, { refetchOnWindowFocus: 'always' });
  const semLocalidade = !form.localidade;
  const objetosLoading = Boolean(form.localidade) && objetos.loading;
  const inventario = useInventarioStatus(form.localidade, { refetchOnWindowFocus: 'always' });
  // Localidade importada antes da 016 (sem serviços): nada de regra nova até a administradora reimportar.
  const desatualizado = Boolean(form.localidade) && inventario.data?.temServicos === false;
  const nome = useVerificarNome({ localidade: form.localidade, espaco: 'regra', nome: form.nomeRegra });
  const nomeRepetido = nome.livre === false;

  // Sugestões e resolvedor de cada campo restrito (o que entra é o nome exato do inventário).
  const sugestoes = useMemo(
    () => Object.fromEntries(CAMPOS.map(({ chave, campo }) => [chave, sugestoesDoCampo(objetos.data, campo)])),
    [objetos.data]
  );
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

  const missing = missingFields(form, lists, { rejeitados, nomeRepetido });
  const missingIds = new Set(missing.map(([id]) => id));
  const errorFor = (id, text) => (showErrors && missingIds.has(id) ? text : undefined);
  /** Erro de um campo restrito: o obrigatório, ou "não encontrado" para o texto que sobrou. */
  const erroDoCampo = (id, obrigatorio) =>
    errorFor(
      id,
      rejeitados[id] ? t('formularios.regra.naoEncontrados', { itens: rejeitados[id].join(', ') }) : obrigatorio
    );
  const nomeErro = nomeRepetido
    ? t(`formularios.regra.nomeRepetido.${nome.motivo === 'chamado' ? 'chamado' : 'firewall'}`)
    : errorFor('regra-nome', t('formularios.regra.informeNome'));

  /** Link para pedir o objeto em Enviar objeto (aba nova: o que já foi preenchido aqui não se perde). */
  const urlEnviarObjeto = (tipo, texto) => {
    const nomeSugerido = splitTokens(texto).at(-1) ?? '';
    return `/objetos?${new URLSearchParams({ localidade: form.localidade, tipo, nome: nomeSugerido })}`;
  };
  const linkEnviarObjeto = (tipo, texto) => (
    <a
      href={urlEnviarObjeto(tipo, texto)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ExternalLink className="size-3.5" aria-hidden="true" />
      {t('formularios.regra.abrirEnviarObjeto')}
    </a>
  );
  /** Conteúdo da lista quando a pesquisa não acha nada. */
  function conteudoNaoEncontrado(pedir, texto) {
    if (!pedir) return t('formularios.regra.naoEncontradoInventario');
    return (
      <div className="grid gap-2">
        <p>{t('formularios.regra.objetoNaoEncontrado')}</p>
        {linkEnviarObjeto(pedir, texto)}
      </div>
    );
  }
  const naoEncontrado = (pedir) => (texto) => conteudoNaoEncontrado(pedir, texto);
  /** Abaixo do campo (alcançável pelo teclado): o link de pedir o objeto quando sobrou texto que não existe. */
  const pedirAbaixo = ({ id, chave, pedir }) =>
    pedir && rejeitados[id] ? (
      <p className="text-xs text-muted-foreground">
        {t('formularios.regra.solicitarCriacao')} {linkEnviarObjeto(pedir, form[`${chave}Text`])}
      </p>
    ) : null;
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
    notFound: naoEncontrado(cfg.pedir),
  });
  const cfg = Object.fromEntries(CAMPOS.map((c) => [c.chave, c]));

  const summary = [
    `${splitAlias(form.interfaceOrigem).nome || '?'} → ${splitAlias(form.interfaceDestino).nome || '?'}`,
    t('formularios.regra.resumoObjetos', { n: lists.origem.length + lists.destino.length }),
    t('formularios.regra.resumoServicos', { n: lists.portas.length }),
    t(
      form.action === 'accept'
        ? form.nat === 'enable'
          ? 'formularios.regra.resumoPermitirNat'
          : 'formularios.regra.resumoPermitir'
        : 'formularios.regra.resumoNegar'
    ),
  ].join(' · ');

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
      nat: form.nat,
    };

    try {
      const r = await criarRegra(payload);
      toast.success(
        r?.numero ? t('formularios.regra.enviadaNumero', { numero: r.numero }) : t('formularios.regra.enviada'),
        {
          description: form.nomeRegra,
        }
      );
      dispatch({ type: 'reset' });
      setShowErrors(false);
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarRegra'));
      // T0 fase 2: o servidor confere de novo o inventário e o nome; os campos mostram o motivo.
      if (err.code === 'nome_duplicado' || err.code === 'objeto_inexistente') setShowErrors(true);
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      if (err.status === 404) dispatch({ type: 'localidade', value: '' });
    }
  };

  const ifPlaceholder = t(
    semLocalidade ? 'formularios.regra.escolhaLocalidadePrimeiro' : 'formularios.seletores.interface'
  );

  return (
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
                error={erroDoCampo('regra-obj-destino', t('formularios.regra.informeObjDestino'))}
              >
                <ChipsInput
                  {...restrito(cfg.destino)}
                  label={t('formularios.regra.objetosDestino')}
                  placeholder={t('formularios.regra.objetosDestinoPlaceholder')}
                  invalid={missingIds.has('regra-obj-destino') && showErrors}
                  aria-describedby={fieldIds('regra-obj-destino', {
                    help: true,
                    error: errorFor('regra-obj-destino', true),
                  })}
                />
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
              <ChipsInput
                {...restrito(cfg.portas)}
                label={t('formularios.regra.portasRotulo')}
                placeholder={t('formularios.regra.portasPlaceholder')}
                invalid={missingIds.has('regra-portas') && showErrors}
                aria-describedby={fieldIds('regra-portas', { help: true, error: errorFor('regra-portas', true) })}
              />
              {pedirAbaixo(cfg.portas)}
            </FormField>
          </FormSection>

          {/* 5. Ação */}
          <FormSection icon={ShieldCheck} title={t('formularios.regra.acao')}>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
              <div className="grid gap-2">
                <Label id="regra-acao-label">{t('formularios.regra.acao')}</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-labelledby="regra-acao-label"
                  value={form.action}
                  // Ignora o clique que "desmarcaria" o item ativo: sempre há uma ação.
                  onValueChange={(value) => value && set('action')(value)}
                  className="w-full sm:w-auto"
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

              {/* NAT só faz sentido com Permitir; com Negar o valor atual segue no payload, como antes. */}
              {form.action === 'accept' && (
                <div className="flex min-h-10 items-center gap-3">
                  <Switch
                    id="regra-nat"
                    checked={form.nat === 'enable'}
                    onCheckedChange={(checked) => set('nat')(checked ? 'enable' : 'disable')}
                    aria-describedby="regra-nat-ajuda"
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="regra-nat">NAT</Label>
                    <p id="regra-nat-ajuda" className="text-xs text-muted-foreground">
                      {t('formularios.regra.natAjuda')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </FormSection>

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
            <FormField id="regra-desc" label={t('formularios.descricao')} help={t('formularios.comentario')}>
              <Input
                id="regra-desc"
                value={form.desc}
                onChange={(e) => set('desc')(e.target.value)}
                placeholder={t('formularios.comentarioPlaceholder')}
                autoComplete="off"
                className="h-10"
                aria-describedby={fieldIds('regra-desc', { help: true })}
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
  );
}
