import { useMemo, useReducer, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Ban, Check, FileText, MapPin, Network, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ChipsInput } from '@/components/forms/chips-input';
import { finalTokens } from '@/components/forms/chips';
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
import { useInterfaces, useLocalidades, useObjetos, usePrefetchLocalidade } from '@/features/rede/hooks';
import { useCriarRegra } from '@/features/tarefas/mutations';
import { useI18n } from '@/i18n';

const FORM_ID = 'form-regra';
const toUpper = (t) => t.toUpperCase();
const semMacaddr = (o) => !(o.info && o.info.toLowerCase().includes('set macaddr'));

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
    case 'localidade':
      // Trocar a localidade limpa interfaces e objetos, que são dela (corrige B16).
      if (event.value === state.localidade) return state;
      return {
        ...state,
        localidade: event.value,
        interfaceOrigem: '',
        interfaceDestino: '',
        origem: [],
        origemText: '',
        destino: [],
        destinoText: '',
      };
    case 'reset':
      // Depois do envio: limpa tudo e mantém a localidade (como o formulário antigo).
      return { ...INITIAL, localidade: state.localidade };
    default:
      return state;
  }
}

/** Campos obrigatórios na ordem da tela: [id do campo, chave do texto do "Falta:"]. */
function missingFields(form, lists) {
  const out = [];
  const f = (chave) => `formularios.regra.faltam.${chave}`;
  if (!form.localidade) out.push(['regra-localidade', f('localidade')]);
  if (!form.interfaceOrigem) out.push(['regra-if-origem', f('ifOrigem')]);
  if (!lists.origem.length) out.push(['regra-obj-origem', f('objOrigem')]);
  if (!form.interfaceDestino) out.push(['regra-if-destino', f('ifDestino')]);
  if (!lists.destino.length) out.push(['regra-obj-destino', f('objDestino')]);
  if (!lists.portas.length) out.push(['regra-portas', f('porta')]);
  if (!form.nomeRegra.trim()) out.push(['regra-nome', f('nome')]);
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
  const objetos = useObjetos(form.localidade);

  // Chips + texto ainda pendente no campo, dividido por vírgula (corrige B15).
  const lists = useMemo(
    () => ({
      origem: finalTokens(form.origem, form.origemText),
      destino: finalTokens(form.destino, form.destinoText),
      users: finalTokens(form.users, form.usersText),
      grupos: finalTokens(form.grupos, form.gruposText),
      portas: finalTokens(form.portas, form.portasText, { transform: toUpper }),
    }),
    [form]
  );

  const missing = missingFields(form, lists);
  const missingIds = new Set(missing.map(([id]) => id));
  const errorFor = (id, text) => (showErrors && missingIds.has(id) ? text : undefined);

  const summary = [
    `${splitAlias(form.interfaceOrigem).nome || '?'} → ${splitAlias(form.interfaceDestino).nome || '?'}`,
    t('formularios.regra.resumoObjetos', { n: lists.origem.length + lists.destino.length }),
    t('formularios.regra.resumoPortas', { n: lists.portas.length }),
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
    if (submitting) return;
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
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      if (err.status === 404) dispatch({ type: 'localidade', value: '' });
    }
  };

  const semLocalidade = !form.localidade;
  const objetosLoading = Boolean(form.localidade) && objetos.loading;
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
                error={errorFor('regra-obj-origem', t('formularios.regra.informeObjOrigem'))}
              >
                <ChipsInput
                  id="regra-obj-origem"
                  label={t('formularios.regra.objetosOrigem')}
                  value={form.origem}
                  onChange={set('origem')}
                  inputValue={form.origemText}
                  onInputValueChange={set('origemText')}
                  suggestions={objetos.data}
                  loading={objetosLoading}
                  placeholder={t('formularios.regra.objetosOrigemPlaceholder')}
                  invalid={missingIds.has('regra-obj-origem') && showErrors}
                  aria-describedby={fieldIds('regra-obj-origem', {
                    help: true,
                    error: errorFor('regra-obj-origem', true),
                  })}
                />
              </FormField>
              <FormField
                id="regra-users"
                label={t('formularios.regra.usuarios')}
                labelFor={false}
                help={t('formularios.regra.usuariosAjuda')}
              >
                <ChipsInput
                  id="regra-users"
                  label={t('formularios.regra.usuarios')}
                  value={form.users}
                  onChange={set('users')}
                  inputValue={form.usersText}
                  onInputValueChange={set('usersText')}
                  placeholder="it.admin, user.vpn"
                  aria-describedby={fieldIds('regra-users', { help: true })}
                />
              </FormField>
              <FormField
                id="regra-grupos"
                label={t('formularios.regra.grupos')}
                labelFor={false}
                help={t('formularios.regra.gruposAjuda')}
              >
                <ChipsInput
                  id="regra-grupos"
                  label={t('formularios.regra.grupos')}
                  value={form.grupos}
                  onChange={set('grupos')}
                  inputValue={form.gruposText}
                  onInputValueChange={set('gruposText')}
                  placeholder="ADM, IT, Dev"
                  aria-describedby={fieldIds('regra-grupos', { help: true })}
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
                error={errorFor('regra-obj-destino', t('formularios.regra.informeObjDestino'))}
              >
                <ChipsInput
                  id="regra-obj-destino"
                  label={t('formularios.regra.objetosDestino')}
                  value={form.destino}
                  onChange={set('destino')}
                  inputValue={form.destinoText}
                  onInputValueChange={set('destinoText')}
                  suggestions={objetos.data}
                  filter={semMacaddr}
                  loading={objetosLoading}
                  placeholder={t('formularios.regra.objetosDestinoPlaceholder')}
                  invalid={missingIds.has('regra-obj-destino') && showErrors}
                  aria-describedby={fieldIds('regra-obj-destino', {
                    help: true,
                    error: errorFor('regra-obj-destino', true),
                  })}
                />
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
              error={errorFor('regra-portas', t('formularios.regra.informePortas'))}
            >
              <ChipsInput
                id="regra-portas"
                label={t('formularios.regra.portasRotulo')}
                value={form.portas}
                onChange={set('portas')}
                inputValue={form.portasText}
                onInputValueChange={set('portasText')}
                transform={toUpper}
                placeholder="ALL, HTTPS, 3389"
                invalid={missingIds.has('regra-portas') && showErrors}
                aria-describedby={fieldIds('regra-portas', { help: true, error: errorFor('regra-portas', true) })}
              />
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
              error={errorFor('regra-nome', t('formularios.regra.informeNome'))}
            >
              <Input
                id="regra-nome"
                value={form.nomeRegra}
                maxLength={35}
                onChange={(e) => set('nomeRegra')(e.target.value)}
                placeholder={t('formularios.regra.nomePlaceholder')}
                autoComplete="off"
                className="h-10"
                aria-invalid={Boolean(errorFor('regra-nome', true)) || undefined}
                aria-describedby={fieldIds('regra-nome', { error: errorFor('regra-nome', true) })}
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

      <SubmitBar summary={summary} missing={missing.map(([, chave]) => t(chave))} submitting={submitting} />
    </form>
  );
}
