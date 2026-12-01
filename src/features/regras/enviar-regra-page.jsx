import { useMemo, useReducer, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Ban, Check, FileText, MapPin, Network, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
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
import { useInterfaces, useLocalidades, useObjetos } from '@/features/rede/hooks';
import { postJson } from '@/lib/api';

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

/** Campos obrigatórios na ordem da tela: [id do campo, texto do "Falta:"]. */
function missingFields(form, lists) {
  const out = [];
  if (!form.localidade) out.push(['regra-localidade', 'localidade']);
  if (!form.interfaceOrigem) out.push(['regra-if-origem', 'interface de origem']);
  if (!lists.origem.length) out.push(['regra-obj-origem', 'objeto de origem']);
  if (!form.interfaceDestino) out.push(['regra-if-destino', 'interface de destino']);
  if (!lists.destino.length) out.push(['regra-obj-destino', 'objeto de destino']);
  if (!lists.portas.length) out.push(['regra-portas', 'porta']);
  if (!form.nomeRegra.trim()) out.push(['regra-nome', 'nome da regra']);
  return out;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

export function EnviarRegraPage() {
  const { uuid, empresaPai } = useAuth();
  const [form, dispatch] = useReducer(reducer, INITIAL);
  const [submitting, setSubmitting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const set = (field) => (value) => dispatch({ type: 'set', field, value });

  const localidades = useLocalidades();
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
    plural(lists.origem.length + lists.destino.length, 'objeto', 'objetos'),
    plural(lists.portas.length, 'porta', 'portas'),
    form.action === 'accept' ? `Permitir${form.nat === 'enable' ? ' com NAT' : ''}` : 'Negar',
  ].join(' · ');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (missing.length) {
      setShowErrors(true);
      focusField(missing[0][0]);
      return;
    }

    // Mesmo payload do FormRegraFW antigo (chaves, ordem e formatos).
    const payload = {
      uuid,
      empresaPai,
      regrafw: 'regrafw',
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
      status: 'aberto',
    };

    setSubmitting(true);
    try {
      await postJson('/api/sendFormFW', payload, 'Erro ao enviar a regra.');
      toast.success('Regra de firewall enviada!', { description: form.nomeRegra });
      dispatch({ type: 'reset' });
      setShowErrors(false);
    } catch (err) {
      toast.error(err.message || 'Erro ao enviar a regra.');
    } finally {
      setSubmitting(false);
    }
  };

  const semLocalidade = !form.localidade;
  const objetosLoading = Boolean(form.localidade) && objetos.loading;
  const ifPlaceholder = semLocalidade ? 'Escolha a localidade primeiro' : 'Selecione uma interface';

  return (
    <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
      <PageContainer size="lg">
        <PageHeader
          title="Enviar regra de firewall"
          description="Monte a política; a empresa Pai recebe o script FortiOS pronto para aplicar."
        />

        <div className="grid gap-4">
          {/* 1. Localidade */}
          <FormSection
            icon={MapPin}
            title="Localidade"
            description="O firewall onde a regra será criada. Trocar a localidade limpa interfaces e objetos."
          >
            {localidades.error ? (
              <InlineError message={localidades.error} onRetry={localidades.reload} />
            ) : (
              <FormField
                id="regra-localidade"
                label="Localidade"
                required
                error={errorFor('regra-localidade', 'Escolha a localidade.')}
                help={!localidades.loading && !localidades.data.length ? 'Nenhuma localidade cadastrada pela empresa Pai.' : undefined}
                className="sm:max-w-md"
              >
                <LocalidadeSelect
                  id="regra-localidade"
                  localidades={localidades.data}
                  loading={localidades.loading}
                  value={form.localidade}
                  onChange={(value) => dispatch({ type: 'localidade', value })}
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
                message={`${objetos.error}. Você ainda pode digitar os nomes dos objetos.`}
                onRetry={objetos.reload}
              />
            )}
          </FormSection>

          {/* 2 e 3. Origem e Destino: lado a lado a partir de lg */}
          <div className="grid gap-4 lg:grid-cols-2">
            <FormSection icon={ArrowUpFromLine} title="Origem" description="De onde parte o tráfego.">
              <FormField
                id="regra-if-origem"
                label="Interface"
                required
                error={errorFor('regra-if-origem', 'Escolha a interface de origem.')}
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
                label="Objetos"
                required
                labelFor={false}
                help="Escolha da lista ou digite e tecle Enter. Colar “a, b” cria dois."
                error={errorFor('regra-obj-origem', 'Informe ao menos um objeto de origem.')}
              >
                <ChipsInput
                  id="regra-obj-origem"
                  label="Objetos de origem"
                  value={form.origem}
                  onChange={set('origem')}
                  inputValue={form.origemText}
                  onInputValueChange={set('origemText')}
                  suggestions={objetos.data}
                  loading={objetosLoading}
                  placeholder="Ex.: LAN_10.0.0.0, SRV-WEB"
                  invalid={missingIds.has('regra-obj-origem') && showErrors}
                  aria-describedby={fieldIds('regra-obj-origem', {
                    help: true,
                    error: errorFor('regra-obj-origem', true),
                  })}
                />
              </FormField>
              <FormField
                id="regra-users"
                label="Usuários"
                labelFor={false}
                help="Opcional. Vira set users."
              >
                <ChipsInput
                  id="regra-users"
                  label="Usuários"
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
                label="Grupos"
                labelFor={false}
                help="Opcional. Vira set groups."
              >
                <ChipsInput
                  id="regra-grupos"
                  label="Grupos"
                  value={form.grupos}
                  onChange={set('grupos')}
                  inputValue={form.gruposText}
                  onInputValueChange={set('gruposText')}
                  placeholder="ADM, IT, Dev"
                  aria-describedby={fieldIds('regra-grupos', { help: true })}
                />
              </FormField>
            </FormSection>

            <FormSection icon={ArrowDownToLine} title="Destino" description="Para onde vai o tráfego.">
              <FormField
                id="regra-if-destino"
                label="Interface"
                required
                error={errorFor('regra-if-destino', 'Escolha a interface de destino.')}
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
                label="Objetos"
                required
                labelFor={false}
                help="Objetos de MAC não aparecem como destino."
                error={errorFor('regra-obj-destino', 'Informe ao menos um objeto de destino.')}
              >
                <ChipsInput
                  id="regra-obj-destino"
                  label="Objetos de destino"
                  value={form.destino}
                  onChange={set('destino')}
                  inputValue={form.destinoText}
                  onInputValueChange={set('destinoText')}
                  suggestions={objetos.data}
                  filter={semMacaddr}
                  loading={objetosLoading}
                  placeholder="Ex.: SRV-DB, all"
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
          <FormSection icon={Network} title="Serviço" description="Serviços do FortiGate (sempre em maiúsculas).">
            <FormField
              id="regra-portas"
              label="Portas / serviços"
              required
              labelFor={false}
              help="Ex.: HTTPS, SSH, 3389. Enter, vírgula ou colar uma lista."
              error={errorFor('regra-portas', 'Informe ao menos uma porta ou serviço.')}
            >
              <ChipsInput
                id="regra-portas"
                label="Portas ou serviços"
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
          <FormSection icon={ShieldCheck} title="Ação">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-8">
              <div className="grid gap-2">
                <Label id="regra-acao-label">Ação</Label>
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
                    <Check aria-hidden="true" /> Permitir
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="deny"
                    className="h-10 flex-1 gap-2 px-4 data-[state=on]:border-destructive/40 data-[state=on]:bg-destructive/10 data-[state=on]:text-destructive"
                  >
                    <Ban aria-hidden="true" /> Negar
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
                      Traduz o IP de origem (set nat enable).
                    </p>
                  </div>
                </div>
              )}
            </div>
          </FormSection>

          {/* 6. Identificação */}
          <FormSection icon={FileText} title="Identificação" columns={2}>
            <FormField
              id="regra-nome"
              label="Nome da regra"
              required
              error={errorFor('regra-nome', 'Informe o nome da regra.')}
            >
              <Input
                id="regra-nome"
                value={form.nomeRegra}
                onChange={(e) => set('nomeRegra')(e.target.value)}
                placeholder="Ex.: LAN-para-SRV-WEB"
                autoComplete="off"
                className="h-10"
                aria-invalid={Boolean(errorFor('regra-nome', true)) || undefined}
                aria-describedby={fieldIds('regra-nome', { error: errorFor('regra-nome', true) })}
              />
            </FormField>
            <FormField id="regra-desc" label="Descrição" help="Vai para o firewall como comentário (set comment).">
              <Input
                id="regra-desc"
                value={form.desc}
                onChange={(e) => set('desc')(e.target.value)}
                placeholder="Um comentário que irá para o firewall"
                autoComplete="off"
                className="h-10"
                aria-describedby={fieldIds('regra-desc', { help: true })}
              />
            </FormField>
            <FormField
              id="regra-obs"
              label="Observação"
              help="Mensagem para quem vai aplicar a regra. Não vai para o script."
              className="sm:col-span-2"
            >
              <Textarea
                id="regra-obs"
                value={form.obs}
                onChange={(e) => set('obs')(e.target.value)}
                placeholder="Ex.: aplicar fora do horário comercial"
                rows={3}
                aria-describedby={fieldIds('regra-obs', { help: true })}
              />
            </FormField>
          </FormSection>
        </div>
      </PageContainer>

      <SubmitBar summary={summary} missing={missing.map(([, text]) => text)} submitting={submitting} />
    </form>
  );
}
